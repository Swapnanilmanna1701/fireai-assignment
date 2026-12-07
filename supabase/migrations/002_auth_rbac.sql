begin;

-- Membership remains server-managed; token/user metadata never grants workspace access.
create function public.current_app_role() returns text
language sql stable security definer set search_path = public, pg_temp
as $$ select role from public.app_users where user_id = auth.uid() $$;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce(public.current_app_role() in ('owner', 'admin'), false) $$;

create function public.has_permission(p_permission text) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(case
    when p_permission = 'records' then public.current_app_role() in ('owner', 'admin')
    when p_permission in ('settings', 'notifications', 'backup', 'access') then public.current_app_role() = 'owner'
    else false
  end, false)
$$;

create function public.require_permission(p_permission text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$ begin
  if not public.has_permission(p_permission) then
    raise exception 'Your role does not allow this action' using errcode = '42501';
  end if;
end $$;

create or replace function public.require_member() returns void
language plpgsql security definer set search_path = public, pg_temp
as $$ begin
  if not public.has_permission('records') and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Access denied' using errcode = '42501';
  end if;
end $$;

create function public.list_members() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$ begin
  perform public.require_permission('access');
  return coalesce((select jsonb_agg(to_jsonb(member) order by member.role, member.user_id) from public.app_users member), '[]'::jsonb);
end $$;

create function public.set_user_role(p_user_id uuid, p_role text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare previous_role text;
begin
  -- Serialize permission changes so two owners cannot concurrently remove the last owner.
  perform pg_advisory_xact_lock(170002);
  perform public.require_permission('access');
  if p_user_id is null then raise exception 'A user ID is required'; end if;
  if p_role is not null and p_role not in ('owner', 'admin') then raise exception 'Unknown workspace role'; end if;
  if not exists(select 1 from auth.users where id = p_user_id) then raise exception 'Create this account in Supabase Auth first'; end if;
  select role into previous_role from public.app_users where user_id = p_user_id for update;
  if previous_role = 'owner' and p_role is distinct from 'owner'
     and (select count(*) from public.app_users where role = 'owner') <= 1 then
    raise exception 'The last owner cannot be removed or demoted';
  end if;
  if p_role is null then
    delete from public.app_users where user_id = p_user_id;
  else
    insert into public.app_users(user_id, role) values(p_user_id, p_role)
    on conflict(user_id) do update set role = excluded.role;
  end if;
end $$;

create function public.audit_access_change() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$ begin
  insert into public.audit_log(actor, table_name, row_id, action, before_data, after_data)
  values(auth.uid(), 'app_users', coalesce(new.user_id, old.user_id), tg_op,
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
create trigger audit_access after insert or update or delete on public.app_users
for each row execute function public.audit_access_change();

-- Device keys and account grants are not exposed to administrators through table reads.
drop policy member_read on public.push_subscriptions;
create policy owner_read on public.push_subscriptions for select to authenticated
using (public.has_permission('notifications'));
revoke all on public.app_users from public, anon, authenticated;

create or replace function public.save_settings(p_settings jsonb) returns void language plpgsql security definer set search_path=public, pg_temp as $$
declare previous jsonb;
begin perform public.require_permission('settings'); if p_settings->>'notify_email'<>'' and p_settings->>'notify_email' !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Invalid owner email'; end if;
 if coalesce(p_settings->>'telegram_chat_id','')<>'' and p_settings->>'telegram_chat_id' !~ '^-?[0-9]+$' then raise exception 'Invalid Telegram chat ID'; end if;
 select to_jsonb(s) into previous from settings s where id=1;
 update settings set due_day=(p_settings->>'due_day')::integer,overdue_repeat_days=(p_settings->>'overdue_repeat_days')::integer,vacancy_repeat_days=(p_settings->>'vacancy_repeat_days')::integer,vacancy_repeat=(p_settings->>'vacancy_repeat')::boolean,alert_time=(p_settings->>'alert_time')::time,email_enabled=(p_settings->>'email_enabled')::boolean,push_enabled=(p_settings->>'push_enabled')::boolean,telegram_enabled=(p_settings->>'telegram_enabled')::boolean,notify_email=p_settings->>'notify_email',telegram_chat_id=p_settings->>'telegram_chat_id' where id=1;
 insert into audit_log(actor,table_name,action,before_data,after_data) values(auth.uid(),'settings','UPDATE',previous,p_settings); end $$;

create or replace function public.backup_data() returns jsonb language plpgsql stable security definer set search_path=public, pg_temp as $$ begin perform public.require_permission('backup'); return jsonb_build_object('apartments',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from apartments snapshot_row),'[]'::jsonb),'units',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from units snapshot_row),'[]'::jsonb),'tenants',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from tenants snapshot_row),'[]'::jsonb),'tenancies',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from tenancies snapshot_row),'[]'::jsonb),'vacancies',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from vacancies snapshot_row),'[]'::jsonb),'rent_records',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from rent_records snapshot_row),'[]'::jsonb),'payments',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from payments snapshot_row),'[]'::jsonb),'settings',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from settings snapshot_row),'[]'::jsonb),'push_subscriptions',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from push_subscriptions snapshot_row),'[]'::jsonb),'notification_log',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from notification_log snapshot_row),'[]'::jsonb),'audit_log',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from audit_log snapshot_row),'[]'::jsonb),'app_users',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from app_users snapshot_row),'[]'::jsonb)); end $$;

create or replace function public.register_push(p_endpoint text,p_subscription jsonb,p_platform text) returns void language plpgsql security definer set search_path=public, pg_temp as $$ begin perform public.require_permission('notifications');
 if not exists(select 1 from app_users where user_id=auth.uid() and role='owner') then raise exception 'Only the owner can register notification devices'; end if;
 if length(p_endpoint)>4096 or length(p_subscription::text)>16384 then raise exception 'Invalid subscription'; end if;
 insert into push_subscriptions(user_id,endpoint,subscription,platform) values(auth.uid(),p_endpoint,p_subscription,p_platform) on conflict(endpoint) do update set subscription=excluded.subscription,user_id=excluded.user_id,platform=excluded.platform; end $$;

-- Harden existing definer functions against temporary-table name shadowing.
do $$ declare f record; begin
  for f in select p.oid::regprocedure signature from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and p.proname in
    ('is_member','require_member','audit_change','ensure_rents','create_unit','move_in',
     'move_out','schedule_rent','save_payment','void_payment','edit_rent_record','import_units',
     'save_settings','register_push','claim_notification','backup_data') loop
    execute format('alter function %s set search_path = public, pg_temp', f.signature);
  end loop;
end $$;

revoke all on function public.current_app_role(), public.has_permission(text),
 public.require_permission(text), public.list_members(), public.set_user_role(uuid,text),
 public.audit_access_change() from public, anon, authenticated;
grant execute on function public.current_app_role(), public.has_permission(text),
 public.require_permission(text), public.list_members(), public.set_user_role(uuid,text)
 to authenticated;
grant execute on function public.current_app_role(), public.has_permission(text),
 public.require_permission(text), public.list_members(), public.set_user_role(uuid,text),
 public.audit_access_change() to service_role;

commit;
