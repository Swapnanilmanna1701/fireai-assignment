-- Disposable test database only, after the other acceptance checks.
reset role;
create temporary table preserved_rows (relation_name text, snapshot jsonb);
do $$ declare relation_name text; snapshot jsonb; begin
  assert exists(select 1 from public.units), 'Reset test needs unit fixtures';
  assert exists(select 1 from public.tenants), 'Reset test needs tenant fixtures';
  assert exists(select 1 from public.rent_records), 'Reset test needs rent fixtures';
  foreach relation_name in array array['public.apartments','public.settings','auth.users','public.push_subscriptions'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(t) order by id),''[]''::jsonb) from %s t', relation_name) into snapshot;
    insert into preserved_rows values(relation_name,snapshot);
  end loop;
end $$;
create temporary table previous_audit_ids as select id from public.audit_log
where table_name not in ('units','tenants','tenancies','vacancies','rent_records','payments','utility_bills','scheduled_tenant_emails');
create temporary table previous_notification_ids as
select id from public.notification_log n where recipient_unit_id is null and recipient_tenant_id is null
and channel not in ('tenant_email','tenant_whatsapp')
and not exists(select 1 from unnest(n.subject_keys) as subject(key)
  where subject.key='overdue' or subject.key like 'vacancy:%' or subject.key like 'tenant-bill:%');
insert into public.notification_log(alert_key,channel,status,recipient_unit_id,recipient_tenant_id,billing_month)
select 'reset-linked-test','tenant_email','sent',unit_id,tenant_id,'2026-02-01' from public.tenancies limit 1;

\ir ../maintenance/clear-rental-data.sql

do $$ declare row record; actual jsonb; begin
  for row in select * from preserved_rows loop
    execute format('select coalesce(jsonb_agg(to_jsonb(t) order by id),''[]''::jsonb) from %s t',row.relation_name) into actual;
    assert actual=row.snapshot, 'Reset changed preserved table: ' || row.relation_name;
  end loop;
  assert not exists(select 1 from previous_audit_ids p where not exists(select 1 from public.audit_log a where a.id=p.id)), 'Unrelated audit history was deleted';
  assert not exists(select 1 from previous_notification_ids p where not exists(select 1 from public.notification_log n where n.id=p.id)), 'Unrelated notification history was deleted';
  assert not exists(select 1 from public.notification_log where alert_key='reset-linked-test'), 'Recipient-linked notification remains';
  assert not exists(select 1 from public.utility_bills), 'Utility bills remain';
  assert not exists(select 1 from public.audit_log where table_name in ('units','tenants','tenancies','vacancies','rent_records','payments','utility_bills')), 'Rental audit snapshots remain';
end $$;
