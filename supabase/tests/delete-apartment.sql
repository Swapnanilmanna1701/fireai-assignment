-- Disposable database only. Direct fixture writes run as the test database owner.
reset role;
set request.jwt.claim.role='authenticated';
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
set request.jwt.claim.is_anonymous='false';
-- PostgreSQL forbids a temporary table's foreign key from referencing a permanent table.
create table deletion_guard(unit_id uuid references public.units(id));
do $$
declare
  target uuid; keep uuid; first_unit uuid; second_unit uuid; inactive_unit uuid; kept_unit uuid;
  shared_tenant uuid; private_tenant uuid; historical_tenant uuid; record_id uuid;
  baseline jsonb; before_failure jsonb; kept_unit_snapshot jsonb; kept_log uuid; deleted_log uuid;
  m date:=date_trunc('month',public.today_ist())::date;
begin
  perform public.ensure_rents();
  baseline:=public.backup_data();
  first_unit:=public.create_unit('Delete test apartment','001','2BHK',13000,m);
  second_unit:=public.create_unit('Delete test apartment','002','1BHK',9000,m);
  inactive_unit:=public.create_unit('Delete test apartment','003','1BHK',9000,m);
  kept_unit:=public.create_unit('Preserved test apartment','001','2BHK',13000,m);
  select apartment_id into target from units where id=first_unit;
  select apartment_id into keep from units where id=kept_unit;
  update units set active=false where id=inactive_unit;
  perform public.move_in(first_unit,'Shared test resident','9000000000','',m,13000,0);
  select tenant_id into shared_tenant from tenancies where unit_id=first_unit;
  perform public.move_in(second_unit,'Historical test resident','9000000001','',m,9000,0);
  select tenant_id into historical_tenant from tenancies where unit_id=second_unit;
  perform public.move_out(second_unit,m);
  perform public.move_in(second_unit,'Private test resident','9000000002','',m,9000,0);
  select tenant_id into private_tenant from tenancies where unit_id=second_unit and end_date is null;
  insert into tenancies(unit_id,tenant_id,start_date,rent_amount) values(kept_unit,shared_tenant,m,13000);
  perform public.ensure_rents();
  select id into record_id from rent_records where unit_id=first_unit limit 1;
  perform public.save_payment(record_id,100,m,'cash','','',gen_random_uuid());
  perform public.save_utility_bill(first_unit,'electricity',m,10,8,null);
  perform public.save_utility_bill(second_unit,'water',m,null,null,100);
  perform public.save_utility_bill(kept_unit,'water',m,null,null,200);
  insert into notification_log(alert_key,channel,status,recipient_unit_id,recipient_tenant_id)
    values('delete-target-test','tenant_email','sent',first_unit,shared_tenant) returning id into deleted_log;
  insert into notification_log(alert_key,channel,status,recipient_unit_id,recipient_tenant_id)
    values('delete-preserved-test','tenant_email','sent',kept_unit,shared_tenant) returning id into kept_log;
  insert into notification_log(alert_key,channel,status,subject_keys)
    select 'delete-vacancy-test','email','sent',array['vacancy:'||id::text] from vacancies where unit_id=inactive_unit;
  select to_jsonb(u) into kept_unit_snapshot from units u where id=kept_unit;
  before_failure:=public.backup_data();

  begin
    perform public.delete_apartment(target,'Wrong apartment');
    raise exception 'Expected confirmation failure';
  exception when others then
    if sqlerrm not like 'Type the apartment name exactly%' then raise; end if;
  end;
  assert public.backup_data()=before_failure;

  -- A late FK failure must roll back earlier payment, utility and tenancy deletions.
  insert into deletion_guard values(first_unit);
  begin
    perform public.delete_apartment(target,'Delete test apartment');
    raise exception 'Expected FK failure';
  exception when foreign_key_violation then null;
  end;
  assert public.backup_data()=before_failure;
  delete from deletion_guard;

  perform public.delete_apartment(target,'Delete test apartment');
  assert not exists(select 1 from apartments where id=target);
  assert not exists(select 1 from units where apartment_id=target);
  assert not exists(select 1 from tenancies where unit_id in (first_unit,second_unit,inactive_unit));
  assert not exists(select 1 from vacancies where unit_id in (first_unit,second_unit,inactive_unit));
  assert not exists(select 1 from rent_records where unit_id in (first_unit,second_unit,inactive_unit));
  assert not exists(select 1 from payments where rent_record_id=record_id);
  assert not exists(select 1 from utility_bills where unit_id in (first_unit,second_unit,inactive_unit));
  assert not exists(select 1 from tenants where id in (private_tenant,historical_tenant));
  assert not exists(select 1 from notification_log where id=deleted_log or alert_key='delete-vacancy-test');
  assert not exists(select 1 from audit_log where row_id in (target,first_unit,second_unit,inactive_unit,private_tenant,historical_tenant,record_id)
    or before_data->>'unit_id' in (first_unit::text,second_unit::text,inactive_unit::text)
    or after_data->>'unit_id' in (first_unit::text,second_unit::text,inactive_unit::text)
    or before_data->>'rent_record_id'=record_id::text or after_data->>'rent_record_id'=record_id::text);
  assert exists(select 1 from apartments where id=keep);
  assert exists(select 1 from units u where id=kept_unit and to_jsonb(u)=kept_unit_snapshot);
  assert exists(select 1 from tenants where id=shared_tenant);
  assert exists(select 1 from tenancies where unit_id=kept_unit and tenant_id=shared_tenant);
  assert exists(select 1 from rent_records where unit_id=kept_unit);
  assert exists(select 1 from utility_bills where unit_id=kept_unit and amount=200);
  assert exists(select 1 from notification_log where id=kept_log);
  assert public.backup_data() @> baseline;

  begin
    perform public.delete_apartment(target,'Delete test apartment');
    raise exception 'Expected missing apartment failure';
  exception when others then
    if sqlerrm not like 'Apartment no longer exists%' then raise; end if;
  end;
  target:=public.create_apartment('Empty deletion test');
  perform public.delete_apartment(target,'Empty deletion test');
  assert not exists(select 1 from apartments where id=target);
  assert not exists(select 1 from audit_log where table_name='apartments' and row_id=target);
end $$;
set role authenticated;
set request.jwt.claim.is_anonymous='true';
select pg_temp.must_fail('select public.delete_apartment(gen_random_uuid(),''Denied'')','Sign in required');
set request.jwt.claim.is_anonymous='false';
select public.create_apartment('Authenticated deletion test') as authenticated_delete_id \gset
select public.delete_apartment(:'authenticated_delete_id','Authenticated deletion test');
reset role;
set role anon;
select pg_temp.must_fail('select public.delete_apartment(gen_random_uuid(),''Denied'')','permission denied');
reset role;
drop table deletion_guard;
