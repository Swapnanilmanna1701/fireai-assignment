-- Disposable database only, after the other acceptance checks.
set request.jwt.claim.role='authenticated';
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
set request.jwt.claim.is_anonymous='false';
set role authenticated;
do $$
declare result jsonb; created_unit uuid; bad_count jsonb;
begin
  result:=public.import_units('[{"apartment_name":"Numbers test property","flat_number":"001","room_type":"2BHK","allotted_rent":13000,"resident_count":2,"start_date":"2026-01-01"}]');
  assert (result->0->>'ok')::boolean;
  created_unit:=(result->0->>'id')::uuid;
  assert exists(select 1 from units where id=created_unit and resident_count=2 and allotted_rent=13000);
  assert not exists(select 1 from tenancies where tenancies.unit_id=created_unit);
  assert exists(select 1 from vacancies where vacancies.unit_id=created_unit and end_date is null);
  assert exists(select 1 from jsonb_array_elements(public.backup_data()->'units') u where u->>'id'=created_unit::text and u->>'resident_count'='2');
  for bad_count in select value from jsonb_array_elements('[null,"",-1,1.5,2147483648]') loop
    result:=public.import_units(jsonb_build_array(jsonb_build_object('apartment_name','Numbers rejected property','flat_number','001','room_type','2BHK','allotted_rent',13000,'resident_count',bad_count,'start_date','2026-01-01')));
    assert not (result->0->>'ok')::boolean;
    assert not exists(select 1 from apartments where name='Numbers rejected property');
  end loop;
  result:=public.import_units('[{"apartment_name":"Numbers test property","flat_number":"002","room_type":"1BHK","allotted_rent":0,"resident_count":0,"start_date":"2026-01-01"},{"apartment_name":"Numbers test property","flat_number":"003","room_type":"1BHK","allotted_rent":9000,"start_date":"2026-01-01"}]');
  assert (result->0->>'ok')::boolean and (result->1->>'ok')::boolean;
  assert exists(select 1 from units where id=(result->0->>'id')::uuid and resident_count=0);
  assert exists(select 1 from units where id=(result->1->>'id')::uuid and resident_count is null);
end $$;
reset role;
set request.jwt.claim.role='anon';
set role anon;
select pg_temp.must_fail('select public.import_units(''[]''::jsonb)','permission denied');
reset role;
