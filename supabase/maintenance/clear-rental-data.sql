-- ONE-TIME DELETION: run manually in the intended project's SQL Editor.
-- First download Settings -> Full backup and keep that file private.
-- Clears this shared workspace's units, residents, tenancies, vacancies,
-- rent, payments, utility bills and their audit/reminder history.
-- Keeps apartments, Auth accounts, settings, device registrations,
-- and history unrelated to the deleted rental records.
-- Do not put this file in the migrations directory.

begin;
set local lock_timeout = '10s';
set local statement_timeout = '60s';

-- Coordinate with rent generation and occupancy changes.
select pg_advisory_xact_lock(170001);
lock table public.units, public.tenants, public.tenancies,
  public.vacancies, public.rent_records, public.payments,
  public.notification_log, public.audit_log in share row exclusive mode;

do $$
begin
  if to_regclass('public.utility_bills') is not null then
    execute 'lock table public.utility_bills in share row exclusive mode';
    execute 'delete from public.utility_bills';
  end if;
end $$;

-- JSON lookup also works on installations without reminder migration 007.
delete from public.notification_log n
where to_jsonb(n)->>'recipient_unit_id' is not null
   or to_jsonb(n)->>'recipient_tenant_id' is not null
   or n.channel in ('tenant_email','tenant_whatsapp')
   or exists (
     select 1 from unnest(n.subject_keys) as subject(key)
     where subject.key = 'overdue'
        or subject.key like 'vacancy:%'
        or subject.key like 'tenant-bill:%'
   );

delete from public.payments;
delete from public.rent_records;
delete from public.vacancies;
delete from public.tenancies;
delete from public.units;
delete from public.tenants;

-- Row-delete triggers retain full snapshots; clear those rental snapshots too.
delete from public.audit_log
where table_name in ('units','tenants','tenancies','vacancies',
  'rent_records','payments','utility_bills','scheduled_tenant_emails');

-- Abort rather than report success if any targeted records remain.
do $$
declare utility_count bigint := 0;
begin
  if to_regclass('public.utility_bills') is not null then
    execute 'select count(*) from public.utility_bills' into utility_count;
  end if;
  if exists(select 1 from public.units)
     or exists(select 1 from public.tenants)
     or exists(select 1 from public.tenancies)
     or exists(select 1 from public.vacancies)
     or exists(select 1 from public.rent_records)
     or exists(select 1 from public.payments)
     or utility_count <> 0 then
    raise exception 'Rental data was not completely cleared; transaction aborted';
  end if;
end $$;

commit;

select 'units' as data_type, count(*) as remaining from public.units
union all select 'tenants', count(*) from public.tenants
union all select 'tenancies', count(*) from public.tenancies
union all select 'vacancies', count(*) from public.vacancies
union all select 'rent_records', count(*) from public.rent_records
union all select 'payments', count(*) from public.payments;
