begin;
-- Apply to a dedicated Supabase project. No tenant or property records are seeded.
revoke create on schema public from public,anon,authenticated;
create table public.app_users (user_id uuid primary key references auth.users(id), role text not null check (role in ('owner','admin')));
alter table public.app_users enable row level security;
create function public.is_member() returns boolean language sql stable security definer set search_path = public as $$ select exists(select 1 from app_users where user_id=auth.uid()) $$;
create function public.require_member() returns void language plpgsql security definer set search_path = public as $$ begin if not is_member() and coalesce(auth.role(),'') <> 'service_role' then raise exception 'Access denied'; end if; end $$;
create table apartments (id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 150));
create unique index apartment_name_unique on apartments(lower(trim(name)));
create table units (id uuid primary key default gen_random_uuid(), apartment_id uuid not null references apartments(id), flat_number text not null check(length(trim(flat_number)) between 1 and 50), unit_type text not null check(length(trim(unit_type)) between 1 and 80), allotted_rent integer not null check(allotted_rent between 0 and 10000000), next_rent integer check(next_rent between 0 and 10000000), next_rent_month date, active boolean not null default true, check((next_rent is null)=(next_rent_month is null)));
create unique index unit_number_unique on units(apartment_id,lower(trim(flat_number)));
create table tenants (id uuid primary key default gen_random_uuid(), full_name text not null check(length(trim(full_name)) between 1 and 150), phone text not null check(phone ~ '^\+?[0-9 ()-]{7,30}$'), email text check(email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'));
create table tenancies (id uuid primary key default gen_random_uuid(), unit_id uuid not null references units(id), tenant_id uuid not null references tenants(id), start_date date not null, end_date date, rent_amount integer not null check(rent_amount between 0 and 10000000), deposit integer not null default 0 check(deposit between 0 and 10000000), due_day integer not null default 5 check(due_day between 1 and 28), check(end_date is null or end_date >= start_date));
create unique index one_open_tenancy on tenancies(unit_id) where end_date is null;
create table vacancies (id uuid primary key default gen_random_uuid(), unit_id uuid not null references units(id), start_date date not null, end_date date, flagged_at timestamptz, rent_at_start integer not null check(rent_at_start >= 0), days_vacant integer, estimated_loss integer, check(end_date is null or end_date>=start_date));
create unique index one_open_vacancy on vacancies(unit_id) where end_date is null;
create table rent_records (id uuid primary key default gen_random_uuid(), tenancy_id uuid not null references tenancies(id), unit_id uuid not null references units(id), month date not null check(extract(day from month)=1), amount_due integer not null check(amount_due between 0 and 10000000), due_date date not null, unique(tenancy_id,month), check(date_trunc('month',due_date)::date=month));
create table payments (id uuid primary key default gen_random_uuid(), rent_record_id uuid not null references rent_records(id), amount integer not null check(amount between 1 and 10000000), paid_on date not null, mode text not null check(mode in ('cash','upi','bank')), reference text not null default '' check(length(reference)<=200), note text not null default '' check(length(note)<=1000), voided_at timestamptz, void_reason text, request_id uuid not null unique, created_at timestamptz not null default now(), check((voided_at is null and void_reason is null) or (voided_at is not null and length(trim(void_reason))>0)));
create table settings (id integer primary key default 1 check(id=1), due_day integer not null default 5 check(due_day between 1 and 28), overdue_repeat_days integer not null default 3 check(overdue_repeat_days between 1 and 30), vacancy_repeat_days integer not null default 7 check(vacancy_repeat_days between 1 and 90), vacancy_repeat boolean not null default true, alert_time time not null default '09:30', email_enabled boolean not null default true, push_enabled boolean not null default true, telegram_enabled boolean not null default false, notify_email text not null default '', telegram_chat_id text not null default '');
insert into settings(id) values(1);
create table push_subscriptions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), endpoint text not null unique, subscription jsonb not null, platform text not null check(platform in ('web','android')), created_at timestamptz not null default now());
create table notification_log (id uuid primary key default gen_random_uuid(), alert_key text not null unique, channel text not null check(channel in ('email','push','telegram')), status text not null check(status in ('sending','sent','failed')), subject_keys text[] not null default '{}', sent_at timestamptz, created_at timestamptz not null default now(), error text, attempts integer not null default 1 check(attempts between 1 and 2));
create table audit_log (id uuid primary key default gen_random_uuid(), actor uuid, table_name text not null, row_id uuid, action text not null, before_data jsonb, after_data jsonb, at timestamptz not null default now());
create function audit_change() returns trigger language plpgsql security definer set search_path=public as $$ begin insert into audit_log(actor,table_name,row_id,action,before_data,after_data) values(auth.uid(),tg_table_name,coalesce(new.id,old.id),tg_op,case when tg_op<>'INSERT' then to_jsonb(old) end,case when tg_op<>'DELETE' then to_jsonb(new) end); return coalesce(new,old); end $$;
do $$ declare t text; begin
 foreach t in array array['apartments','units','tenants','tenancies','vacancies','rent_records','payments','settings','push_subscriptions','notification_log','audit_log'] loop
 execute format('alter table %I enable row level security',t);
 execute format('create policy member_read on %I for select to authenticated using (public.is_member())',t);
 execute format('grant select on %I to authenticated',t);
 execute format('revoke insert,update,delete on %I from anon,authenticated',t);
 end loop;
 foreach t in array array['apartments','units','tenants','tenancies','vacancies','rent_records','payments'] loop
 execute format('create trigger audit_row after insert or update or delete on %I for each row execute function audit_change()',t);
 end loop;
end $$;
create function today_ist() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
-- Every run catches up missed months; snapshots already present are never changed.
create function ensure_rents() returns void language plpgsql security definer set search_path=public as $$
declare t record; m date; stop_date date; amount integer; d integer;
begin perform require_member(); perform pg_advisory_xact_lock(170001);
 select due_day into d from settings where id=1;
 for t in select te.*,u.allotted_rent,u.next_rent,u.next_rent_month from tenancies te join units u on u.id=te.unit_id loop
 stop_date:=least(coalesce(t.end_date,today_ist()),today_ist());
 for m in select generate_series(date_trunc('month',t.start_date),date_trunc('month',stop_date),interval '1 month')::date loop
 amount:=case when t.next_rent_month is not null and m>=t.next_rent_month then t.next_rent else t.allotted_rent end;
 insert into rent_records(tenancy_id,unit_id,month,amount_due,due_date) values(t.id,t.unit_id,m,amount,m+(d-1)) on conflict(tenancy_id,month) do nothing;
 end loop; end loop;
 update units set allotted_rent=next_rent,next_rent=null,next_rent_month=null where next_rent_month<=date_trunc('month',today_ist())::date;
 update vacancies set flagged_at=coalesce(flagged_at,now()) where end_date is null and today_ist()-start_date>15;
end $$;
create function create_unit(p_apartment text,p_flat text,p_type text,p_rent integer,p_start date) returns uuid language plpgsql security definer set search_path=public as $$
declare a uuid; u uuid;
begin perform require_member(); if p_start>today_ist() or p_start<'2000-01-01' then raise exception 'Enter a valid past start date'; end if;
 insert into apartments(name) values(trim(p_apartment)) on conflict(lower(trim(name))) do update set name=apartments.name returning id into a;
 insert into units(apartment_id,flat_number,unit_type,allotted_rent) values(a,trim(p_flat),trim(p_type),p_rent) returning id into u;
 insert into vacancies(unit_id,start_date,rent_at_start) values(u,p_start,p_rent); return u; end $$;
create function move_in(p_unit uuid,p_name text,p_phone text,p_email text,p_start date,p_rent integer,p_deposit integer default 0) returns uuid language plpgsql security definer set search_path=public as $$
declare tenant uuid; tenancy uuid; v vacancies; d integer;
begin perform require_member(); perform pg_advisory_xact_lock(170001); perform 1 from units where id=p_unit for update;
 if not found then raise exception 'Unit not found'; end if;
 if p_start>today_ist() or p_start<'2000-01-01' then raise exception 'Move-in date must be today or earlier'; end if;
 if exists(select 1 from tenancies where unit_id=p_unit and (end_date is null or end_date>p_start)) then raise exception 'Tenancy overlaps an existing resident'; end if;
 select * into v from vacancies where unit_id=p_unit and end_date is null for update;
 if v.id is null or p_start<v.start_date then raise exception 'Move-in must be on or after vacancy start'; end if;
 insert into tenants(full_name,phone,email) values(trim(p_name),trim(p_phone),nullif(trim(p_email),'')) returning id into tenant;
 select due_day into d from settings where id=1;
 insert into tenancies(unit_id,tenant_id,start_date,rent_amount,deposit,due_day) values(p_unit,tenant,p_start,p_rent,p_deposit,d) returning id into tenancy;
 update vacancies set end_date=p_start,days_vacant=p_start-start_date,estimated_loss=round(rent_at_start::numeric/30*(p_start-start_date)) where id=v.id;
 update units set allotted_rent=p_rent,next_rent=null,next_rent_month=null where id=p_unit;
 perform ensure_rents(); return tenancy; end $$;
create function move_out(p_unit uuid,p_end date) returns void language plpgsql security definer set search_path=public as $$
declare t tenancies; rent integer;
begin perform require_member(); perform pg_advisory_xact_lock(170001); perform 1 from units where id=p_unit for update;
 select * into t from tenancies where unit_id=p_unit and end_date is null for update;
 if t.id is null then raise exception 'No active tenancy'; end if;
 if p_end<t.start_date or p_end>today_ist() then raise exception 'Invalid move-out date'; end if;
 if exists(select 1 from rent_records where tenancy_id=t.id and month>date_trunc('month',p_end)::date) then raise exception 'Later rent records exist. Move-out cannot precede recorded months'; end if;
 update tenancies set end_date=p_end where id=t.id;
 select allotted_rent into rent from units where id=p_unit;
 insert into vacancies(unit_id,start_date,rent_at_start) values(p_unit,p_end,rent);
 perform ensure_rents(); end $$;
create function schedule_rent(p_unit uuid,p_amount integer) returns void language plpgsql security definer set search_path=public as $$ begin perform require_member(); perform ensure_rents(); update units set next_rent=p_amount,next_rent_month=(date_trunc('month',today_ist())+interval '1 month')::date where id=p_unit; if not found then raise exception 'Unit not found'; end if; end $$;
create function save_payment(p_record uuid,p_amount integer,p_date date,p_mode text,p_reference text,p_note text,p_request uuid,p_payment uuid default null) returns uuid language plpgsql security definer set search_path=public as $$
declare r rent_records; total bigint; result uuid; old_payment payments;
begin perform require_member(); select * into r from rent_records where id=p_record for update;
 if r.id is null then raise exception 'Rent record not found'; end if;
 if p_payment is null then select id into result from payments where request_id=p_request; if result is not null then return result; end if;
 else select * into old_payment from payments where id=p_payment and rent_record_id=p_record for update;
 if old_payment.id is null or old_payment.voided_at is not null then raise exception 'Payment cannot be edited'; end if; end if;
 if p_date>today_ist() or p_date<'2000-01-01' then raise exception 'Payment date must be today or earlier'; end if;
 select coalesce(sum(amount),0) into total from payments where rent_record_id=p_record and voided_at is null and (p_payment is null or id<>p_payment);
 if total+p_amount>r.amount_due then raise exception 'Amount exceeds the balance. Split the extra into the next month'; end if;
 if p_payment is null then insert into payments(rent_record_id,amount,paid_on,mode,reference,note,request_id) values(p_record,p_amount,p_date,p_mode,coalesce(p_reference,''),coalesce(p_note,''),p_request) returning id into result;
 else update payments set amount=p_amount,paid_on=p_date,mode=p_mode,reference=coalesce(p_reference,''),note=coalesce(p_note,'') where id=p_payment returning id into result; end if;
 return result; end $$;
create function void_payment(p_payment uuid,p_reason text) returns void language plpgsql security definer set search_path=public as $$
declare r uuid;
begin perform require_member(); if p_reason is null or length(trim(p_reason))=0 or length(p_reason)>1000 then raise exception 'A reason is required (up to 1000 characters)'; end if;
 select rent_record_id into r from payments where id=p_payment;
 perform 1 from rent_records where id=r for update;
 update payments set voided_at=now(),void_reason=trim(p_reason) where id=p_payment and voided_at is null;
 if not found then raise exception 'Payment is missing or already voided'; end if; end $$;
create function edit_rent_record(p_record uuid,p_amount integer) returns void language plpgsql security definer set search_path=public as $$
declare paid bigint;
begin perform require_member(); perform 1 from rent_records where id=p_record for update; if not found then raise exception 'Record not found'; end if;
 select coalesce(sum(amount),0) into paid from payments where rent_record_id=p_record and voided_at is null;
 if p_amount<paid then raise exception 'Amount due cannot be less than payments received'; end if;
 update rent_records set amount_due=p_amount where id=p_record; end $$;
create function import_units(p_rows jsonb) returns jsonb language plpgsql security definer set search_path=public as $$
declare row jsonb; u uuid; result jsonb='[]'::jsonb; row_num integer=0;
begin perform require_member(); if jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>500 then raise exception 'Import must contain at most 500 rows'; end if;
 for row in select * from jsonb_array_elements(p_rows) loop row_num:=row_num+1;
 begin u:=create_unit(row->>'apartment_name',row->>'flat_number',row->>'room_type',(row->>'allotted_rent')::integer,(row->>'start_date')::date);
 if nullif(trim(row->>'resident_name'),'') is not null then perform move_in(u,row->>'resident_name',row->>'phone',coalesce(row->>'email',''),(row->>'start_date')::date,(row->>'allotted_rent')::integer,0); end if;
 result:=result||jsonb_build_object('row',row_num,'id',u,'ok',true);
 exception when others then result:=result||jsonb_build_object('row',row_num,'ok',false,'error',case when sqlstate='23505' then 'Duplicate apartment and flat number' else sqlerrm end); end;
 end loop; return result; end $$;
create function save_settings(p_settings jsonb) returns void language plpgsql security definer set search_path=public as $$
declare previous jsonb;
begin perform require_member(); if p_settings->>'notify_email'<>'' and p_settings->>'notify_email' !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Invalid owner email'; end if;
 if coalesce(p_settings->>'telegram_chat_id','')<>'' and p_settings->>'telegram_chat_id' !~ '^-?[0-9]+$' then raise exception 'Invalid Telegram chat ID'; end if;
 select to_jsonb(s) into previous from settings s where id=1;
 update settings set due_day=(p_settings->>'due_day')::integer,overdue_repeat_days=(p_settings->>'overdue_repeat_days')::integer,vacancy_repeat_days=(p_settings->>'vacancy_repeat_days')::integer,vacancy_repeat=(p_settings->>'vacancy_repeat')::boolean,alert_time=(p_settings->>'alert_time')::time,email_enabled=(p_settings->>'email_enabled')::boolean,push_enabled=(p_settings->>'push_enabled')::boolean,telegram_enabled=(p_settings->>'telegram_enabled')::boolean,notify_email=p_settings->>'notify_email',telegram_chat_id=p_settings->>'telegram_chat_id' where id=1;
 insert into audit_log(actor,table_name,action,before_data,after_data) values(auth.uid(),'settings','UPDATE',previous,p_settings); end $$;
create function register_push(p_endpoint text,p_subscription jsonb,p_platform text) returns void language plpgsql security definer set search_path=public as $$ begin perform require_member();
 if not exists(select 1 from app_users where user_id=auth.uid() and role='owner') then raise exception 'Only the owner can register notification devices'; end if;
 if length(p_endpoint)>4096 or length(p_subscription::text)>16384 then raise exception 'Invalid subscription'; end if;
 insert into push_subscriptions(user_id,endpoint,subscription,platform) values(auth.uid(),p_endpoint,p_subscription,p_platform) on conflict(endpoint) do update set subscription=excluded.subscription,user_id=excluded.user_id,platform=excluded.platform; end $$;
-- Service-only atomic claim prevents concurrent jobs from delivering the same channel twice.
create function claim_notification(p_key text,p_channel text,p_subjects text[],p_attempts integer default 1) returns uuid language plpgsql security definer set search_path=public as $$ declare result uuid; begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service access required'; end if;
 insert into notification_log(alert_key,channel,status,subject_keys,attempts) values(p_key,p_channel,'sending',p_subjects,p_attempts) on conflict(alert_key) do nothing returning id into result; return result; end $$;
create view v_unit_month_status with(security_invoker=true) as select r.*,coalesce(p.paid,0)::bigint amount_paid,(r.amount_due-coalesce(p.paid,0))::bigint balance,case when coalesce(p.paid,0)>=r.amount_due then 'Paid' when today_ist()>r.due_date then 'Overdue' else 'Pending' end status,greatest(0,today_ist()-r.due_date) days_late,u.apartment_id from rent_records r join units u on u.id=r.unit_id left join lateral(select sum(amount) paid from payments where rent_record_id=r.id and voided_at is null)p on true;
create view v_monthly_totals with(security_invoker=true) as select month,apartment_id,sum(amount_due) expected,sum(amount_paid) collected,sum(balance) due from v_unit_month_status group by month,apartment_id;
create view v_open_vacancies with(security_invoker=true) as select v.*,greatest(0,today_ist()-start_date) current_days,(today_ist()-start_date>15) flagged,round(rent_at_start::numeric/30*greatest(0,today_ist()-start_date)) current_estimated_loss from vacancies v where end_date is null;
grant select on v_unit_month_status,v_monthly_totals,v_open_vacancies to authenticated;
create function backup_data() returns jsonb language plpgsql stable security definer set search_path=public as $$ begin perform require_member(); return jsonb_build_object('apartments',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from apartments snapshot_row),'[]'::jsonb),'units',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from units snapshot_row),'[]'::jsonb),'tenants',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from tenants snapshot_row),'[]'::jsonb),'tenancies',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from tenancies snapshot_row),'[]'::jsonb),'vacancies',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from vacancies snapshot_row),'[]'::jsonb),'rent_records',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from rent_records snapshot_row),'[]'::jsonb),'payments',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from payments snapshot_row),'[]'::jsonb),'settings',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from settings snapshot_row),'[]'::jsonb),'push_subscriptions',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from push_subscriptions snapshot_row),'[]'::jsonb),'notification_log',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from notification_log snapshot_row),'[]'::jsonb),'audit_log',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from audit_log snapshot_row),'[]'::jsonb),'app_users',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from app_users snapshot_row),'[]'::jsonb)); end $$;
-- Explicit function grants: anonymous callers cannot invoke any business mutation.
do $$ declare f record; begin for f in select p.oid::regprocedure signature,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' loop
 execute format('revoke all on function %s from public,anon,authenticated',f.signature);
 if f.proname not in ('audit_change','claim_notification') then execute format('grant execute on function %s to authenticated',f.signature); end if;
 execute format('grant execute on function %s to service_role',f.signature);
 end loop; end $$;
grant all on all tables in schema public to service_role;

commit;
