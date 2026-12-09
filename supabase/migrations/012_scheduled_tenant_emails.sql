begin;
alter table public.settings add column email_scheduler_checked_at timestamptz;
create table public.scheduled_tenant_emails (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  unit_id uuid not null references public.units(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  billing_month date not null check (extract(day from billing_month)=1),
  scheduled_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','sending','sent','failed','skipped','cancelled')),
  created_at timestamptz not null default now(),
  created_by uuid not null,
  claimed_at timestamptz,
  finished_at timestamptz,
  error text,
  unique(batch_id,unit_id)
);
create unique index one_pending_scheduled_email on public.scheduled_tenant_emails(unit_id,billing_month)
  where status in ('pending','sending');
create index due_scheduled_emails on public.scheduled_tenant_emails(scheduled_at) where status='pending';
alter table public.scheduled_tenant_emails enable row level security;
create policy member_read on public.scheduled_tenant_emails for select to authenticated using (public.is_signed_in());
revoke all on public.scheduled_tenant_emails from public,anon,authenticated;
grant select on public.scheduled_tenant_emails to authenticated;
grant all on public.scheduled_tenant_emails to service_role;
create trigger scheduled_email_audit after insert or update or delete on public.scheduled_tenant_emails
  for each row execute function public.audit_change();

create function public.schedule_tenant_emails(p_batch uuid,p_month date,p_scheduled_at timestamptz,p_recipients jsonb) returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare recipient record; total integer;
begin
  perform public.require_member();
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if p_batch is null then raise exception 'Schedule identifier is required'; end if;
  perform pg_advisory_xact_lock(hashtext(p_batch::text));
  -- A retry after a lost response returns the original batch without queuing duplicates.
  if exists(select 1 from scheduled_tenant_emails where batch_id=p_batch) then
    if exists(select 1 from scheduled_tenant_emails where batch_id=p_batch and created_by<>auth.uid()) then raise exception 'Schedule identifier is already in use'; end if;
    return (select count(*)::integer from scheduled_tenant_emails where batch_id=p_batch);
  end if;
  if not exists(select 1 from settings where id=1 and email_scheduler_checked_at>now()-interval '3 minutes') then
    raise exception 'Email scheduler is not connected. Complete scheduler setup before scheduling.';
  end if;
  if p_month is null or extract(day from p_month)<>1 or p_month<'2000-01-01' or p_month>date_trunc('month',now() at time zone 'Asia/Kolkata')::date then raise exception 'Choose a current or past billing month'; end if;
  if p_scheduled_at is null or not isfinite(p_scheduled_at) or p_scheduled_at<=now() or p_scheduled_at>now()+interval '1 year' then raise exception 'Choose a future date and time within one year'; end if;
  if (p_scheduled_at at time zone 'Asia/Kolkata')::date<=p_month+4 then raise exception 'Overdue emails can be scheduled from the 6th of the billing month'; end if;
  if p_recipients is null or jsonb_typeof(p_recipients)<>'array' then raise exception 'Choose eligible recipients'; end if;
  if jsonb_array_length(p_recipients) not between 1 and 500 then raise exception 'Choose between 1 and 500 recipients'; end if;
  for recipient in select * from jsonb_to_recordset(p_recipients) as r(unit_id uuid,tenant_id uuid) loop
    if not exists(select 1 from tenants t where t.id=recipient.tenant_id and t.reminder_email and coalesce(t.email,'') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
      or not exists(select 1 from rent_records r join tenancies t on t.id=r.tenancy_id where r.unit_id=recipient.unit_id and r.month=p_month and t.tenant_id=recipient.tenant_id)
      or exists(select 1 from rent_records r join tenancies t on t.id=r.tenancy_id where r.unit_id=recipient.unit_id and r.month=p_month and t.tenant_id<>recipient.tenant_id)
    then raise exception 'Recipient details changed. Refresh before scheduling.'; end if;
    insert into scheduled_tenant_emails(batch_id,unit_id,tenant_id,billing_month,scheduled_at,created_by)
      values(p_batch,recipient.unit_id,recipient.tenant_id,p_month,p_scheduled_at,auth.uid()) on conflict do nothing;
  end loop;
  select count(*) into total from scheduled_tenant_emails where batch_id=p_batch;
  if total=0 then raise exception 'These flats already have pending scheduled emails'; end if;
  return total;
end $$;

create function public.cancel_scheduled_emails(p_batch uuid) returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare total integer;
begin
  perform public.require_member();
  update scheduled_tenant_emails set status='cancelled',finished_at=now() where batch_id=p_batch and status='pending';
  get diagnostics total = row_count;
  return total;
end $$;

create function public.claim_scheduled_tenant_email() returns setof public.scheduled_tenant_emails
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update settings set email_scheduler_checked_at=now() where id=1;
  -- Never resend an interrupted SMTP submission automatically: it may already have been accepted.
  update scheduled_tenant_emails set status='failed',finished_at=now(),error='Delivery interrupted. Check the sender Sent folder and delivery log before scheduling again.'
    where status='sending' and claimed_at<now()-interval '10 minutes';
  return query with candidate as (
    select id from scheduled_tenant_emails where status='pending' and scheduled_at<=now()
    order by scheduled_at,id for update skip locked limit 1
  ) update scheduled_tenant_emails s set status='sending',claimed_at=now()
    from candidate c where s.id=c.id returning s.*;
end $$;

revoke all on function public.schedule_tenant_emails(uuid,date,timestamptz,jsonb),public.cancel_scheduled_emails(uuid),public.claim_scheduled_tenant_email() from public,anon,authenticated;
grant execute on function public.schedule_tenant_emails(uuid,date,timestamptz,jsonb),public.cancel_scheduled_emails(uuid) to authenticated;
grant execute on function public.claim_scheduled_tenant_email() to service_role;

create or replace function public.backup_data() returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  perform public.require_member();
  return jsonb_build_object(
    'apartments',coalesce((select jsonb_agg(to_jsonb(t)) from apartments t),'[]'::jsonb),
    'units',coalesce((select jsonb_agg(to_jsonb(t)) from units t),'[]'::jsonb),
    'tenants',coalesce((select jsonb_agg(to_jsonb(t)) from tenants t),'[]'::jsonb),
    'tenancies',coalesce((select jsonb_agg(to_jsonb(t)) from tenancies t),'[]'::jsonb),
    'vacancies',coalesce((select jsonb_agg(to_jsonb(t)) from vacancies t),'[]'::jsonb),
    'rent_records',coalesce((select jsonb_agg(to_jsonb(t)) from rent_records t),'[]'::jsonb),
    'payments',coalesce((select jsonb_agg(to_jsonb(t)) from payments t),'[]'::jsonb),
    'utility_bills',coalesce((select jsonb_agg(to_jsonb(t)) from utility_bills t),'[]'::jsonb),
    'settings',coalesce((select jsonb_agg(to_jsonb(t)) from settings t),'[]'::jsonb),
    'push_subscriptions',coalesce((select jsonb_agg(to_jsonb(t)) from push_subscriptions t),'[]'::jsonb),
    'notification_log',coalesce((select jsonb_agg(to_jsonb(t)) from notification_log t),'[]'::jsonb),
    'scheduled_tenant_emails',coalesce((select jsonb_agg(to_jsonb(t)) from scheduled_tenant_emails t),'[]'::jsonb),
    'audit_log',coalesce((select jsonb_agg(to_jsonb(t)) from audit_log t),'[]'::jsonb));
end $$;
notify pgrst,'reload schema';
commit;
