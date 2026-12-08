-- Disposable database only, after the existing acceptance and authentication checks.
set request.jwt.claim.role='authenticated';
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
set role authenticated;
select public.create_unit('Tenant CSV property','001','2BHK',9000,'2026-02-01');
do $$
declare result jsonb; existing_unit uuid; tenant_count integer; rent_count integer;
begin
  select u.id into existing_unit from units u join apartments a on a.id=u.apartment_id where a.name='Tenant CSV property' and u.flat_number='001';
  result := public.import_tenants('[
    {"resident_name":"CSV Resident","apartment_name":"tenant csv property","flat_number":"001","room_type":"2BHK","allotted_rent":12000,"start_date":"2026-02-07"},
    {"resident_name":"Other Resident","apartment_name":"New CSV property","flat_number":"002","room_type":"3BHK","allotted_rent":15000,"start_date":"2026-02-07"}
  ]');
  assert result->0->>'ok' = 'true' and result->1->>'ok' = 'true', result::text;
  assert (select count(*)=1 from units where id=existing_unit);
  assert (select allotted_rent=12000 from units where id=existing_unit);
  assert (select count(*)=1 from tenancies where unit_id=existing_unit and end_date is null);
  assert (select full_name='CSV Resident' and phone='' and email is null from tenants where id=(select tenant_id from tenancies where unit_id=existing_unit and end_date is null));
  assert not exists(select 1 from vacancies where unit_id=existing_unit and end_date is null);
  assert (select amount_due=12000 from rent_records where unit_id=existing_unit and month='2026-02-01');
  select count(*) into tenant_count from tenants;
  select count(*) into rent_count from rent_records;
  result := public.import_tenants('[{"resident_name":"Replacement","apartment_name":"Tenant CSV property","flat_number":"001","room_type":"2BHK","allotted_rent":1,"start_date":"2026-02-07"}]');
  assert result->0->>'ok' = 'false' and result->0->>'error' like '%already occupied%';
  assert (select count(*)=tenant_count from tenants);
  assert (select count(*)=rent_count from rent_records);
  assert (select allotted_rent=12000 from units where id=existing_unit);
  perform public.move_out(existing_unit,'2026-02-07');
  result := public.import_tenants('[{"resident_name":"Next Resident","apartment_name":"Tenant CSV property","flat_number":"001","room_type":"2BHK","allotted_rent":13000,"start_date":"2026-02-07"}]');
  assert result->0->>'ok' = 'true';
  assert (select count(*)=2 from tenancies where unit_id=existing_unit);
  assert (select count(*)=1 from rent_records where unit_id=existing_unit and amount_due=12000), 'Previous rent changed';
end $$;
select public.create_unit('Tenant CSV property','003','1BHK',5000,'2026-02-05');
do $$ declare result jsonb; begin
  result := public.import_tenants('[
    {"resident_name":"Wrong type","apartment_name":"Tenant CSV property","flat_number":"003","room_type":"2BHK","allotted_rent":5000,"start_date":"2026-02-07"},
    {"resident_name":"Too early","apartment_name":"Tenant CSV property","flat_number":"003","room_type":"1BHK","allotted_rent":5000,"start_date":"2026-02-01"},
    {"resident_name":"Valid Row","apartment_name":"Tenant CSV property","flat_number":"003","room_type":"1BHK","allotted_rent":5000,"start_date":"2026-02-07"},
    {"resident_name":"Duplicate Row","apartment_name":"tenant csv property","flat_number":"003","room_type":"1BHK","allotted_rent":5000,"start_date":"2026-02-07"},
    {"resident_name":"Missing Rent","apartment_name":"Should not exist","flat_number":"004","room_type":"1BHK","start_date":"2026-02-07"}
  ]');
  assert result->0->>'ok'='false' and result->0->>'error' like '%does not match%';
  assert result->1->>'ok'='false' and result->1->>'error' like '%vacancy start%';
  assert result->2->>'ok'='true';
  assert result->3->>'ok'='false';
  assert result->4->>'ok'='false';
  assert not exists(select 1 from apartments where name='Should not exist');
end $$;
select pg_temp.must_fail('select public.import_tenants(null)', 'must be an array');
select pg_temp.must_fail('select public.import_tenants(''{}'')', 'must be an array');
select pg_temp.must_fail('select public.import_tenants(''[]'')', 'between 1 and 500');
select pg_temp.must_fail('select public.import_tenants((select jsonb_agg(''{}''::jsonb) from generate_series(1,501)))', 'between 1 and 500');

-- Force a downstream failure to verify per-row atomic rollback even after creating a flat.
reset role;
create function pg_temp.reject_test_tenant() returns trigger language plpgsql as $$ begin
  if new.full_name='Reject test row' then raise exception 'Test rejection'; end if;
  return new;
end $$;
create trigger reject_test_tenant before insert on public.tenants for each row execute function pg_temp.reject_test_tenant();
set role authenticated;
do $$ declare result jsonb; begin
  result := public.import_tenants('[{"resident_name":"Reject test row","apartment_name":"Rolled back property","flat_number":"1","room_type":"1BHK","allotted_rent":5000,"start_date":"2026-02-07"}]');
  assert result->0->>'ok'='false';
  assert not exists(select 1 from apartments where name='Rolled back property');
end $$;
reset role;
drop trigger reject_test_tenant on public.tenants;
set role authenticated;
set request.jwt.claim.sub='';
select pg_temp.must_fail('select public.import_tenants(''[]'')','Sign in required');
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
set request.jwt.claim.is_anonymous='true';
select pg_temp.must_fail('select public.import_tenants(''[]'')','Sign in required');
set request.jwt.claim.is_anonymous='false';
reset role;
set role anon;
select pg_temp.must_fail('select public.import_tenants(''[]'')','permission denied');
reset role;
