-- Disposable database only, after migrations and the earlier acceptance checks.
set request.jwt.claim.role='authenticated';
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
set request.jwt.claim.is_anonymous='false';
set role authenticated;
do $$
declare
  result jsonb; input jsonb; target uuid; tenant uuid; tenancy uuid;
  rent_count integer; tenant_count integer; rent_snapshot jsonb;
  m date:=date_trunc('month',public.today_ist())::date;
begin
  result:=public.import_units(jsonb_build_array(jsonb_build_object(
    'apartment_name','Tenant sheet sync test','flat_number','001','room_type','2BHK',
    'allotted_rent',13000,'resident_count',2,'start_date',m)));
  assert (result->0->>'ok')::boolean;
  target:=(result->0->>'id')::uuid;
  input:=jsonb_build_object('unit_id',target,'expected_tenancy_id',null,
    'apartment_name','tenant SHEET sync test','flat_number','001','resident_name','Sheet Resident',
    'phone','+919876543210','email','resident@example.test','start_date',m,
    'allotted_rent',1,'room_type','tampered');
  result:=public.sync_tenants(jsonb_build_array(input));
  assert (result->0->>'ok')::boolean;
  select id,tenant_id into tenancy,tenant from tenancies where unit_id=target and end_date is null;
  assert tenancy is not null;
  assert exists(select 1 from tenants where id=tenant and full_name='Sheet Resident' and phone='+919876543210' and email='resident@example.test' and not reminder_email and not reminder_whatsapp);
  assert not exists(select 1 from vacancies where unit_id=target and end_date is null);
  assert exists(select 1 from units where id=target and allotted_rent=13000 and unit_type='2BHK' and resident_count=2);
  assert exists(select 1 from rent_records where unit_id=target and amount_due=13000 and month=m);
  select count(*) into rent_count from rent_records;
  select count(*) into tenant_count from tenants;
  select jsonb_agg(to_jsonb(r)) into rent_snapshot from rent_records r where unit_id=target;

  -- A stale vacant preview cannot replace or duplicate the tenant created above.
  result:=public.sync_tenants(jsonb_build_array(input));
  assert not (result->0->>'ok')::boolean and result->0->>'error' like '%Occupancy changed%';
  input:=input||jsonb_build_object('expected_tenancy_id',tenancy,'phone','+919876543211','email','updated@example.test');
  result:=public.sync_tenants(jsonb_build_array(input));
  assert (result->0->>'ok')::boolean;
  assert exists(select 1 from tenants where id=tenant and phone='+919876543211' and email='updated@example.test');
  assert (select count(*) from tenants)=tenant_count;
  assert (select count(*) from rent_records)=rent_count;
  assert (select jsonb_agg(to_jsonb(r)) from rent_records r where unit_id=target)=rent_snapshot;
  assert exists(select 1 from tenancies where id=tenancy and tenant_id=tenant and start_date=m);

  result:=public.sync_tenants(jsonb_build_array(input||jsonb_build_object('phone','','email','')));
  assert (result->0->>'ok')::boolean;
  assert exists(select 1 from tenants where id=tenant and phone='+919876543211' and email='updated@example.test');
  result:=public.sync_tenants(jsonb_build_array(input||jsonb_build_object('resident_name','Replacement')));
  assert not (result->0->>'ok')::boolean and result->0->>'error' like '%different resident%';
  result:=public.sync_tenants(jsonb_build_array(input||jsonb_build_object('start_date',m-1)));
  assert not (result->0->>'ok')::boolean and result->0->>'error' like '%existing Date of Join%';
  result:=public.sync_tenants(jsonb_build_array(input||jsonb_build_object('phone','invalid')));
  assert not (result->0->>'ok')::boolean;
  result:=public.sync_tenants(jsonb_build_array(input||jsonb_build_object('email','invalid')));
  assert not (result->0->>'ok')::boolean;
  result:=public.sync_tenants(jsonb_build_array(input||jsonb_build_object('unit_id',gen_random_uuid())));
  assert not (result->0->>'ok')::boolean and result->0->>'error' like '%Flat not found%';
  result:=public.sync_tenants(jsonb_build_array(input,input));
  assert (result->0->>'ok')::boolean and not (result->1->>'ok')::boolean;
  assert exists(select 1 from tenants where id=tenant and full_name='Sheet Resident' and phone='+919876543211' and email='updated@example.test');

  target:=public.create_unit('Tenant sheet sync test','002','1BHK',9000,public.today_ist());
  input:=input||jsonb_build_object('unit_id',target,'flat_number','002','expected_tenancy_id',null,'start_date',public.today_ist()-1);
  result:=public.sync_tenants(jsonb_build_array(input));
  assert not (result->0->>'ok')::boolean and result->0->>'error' like '%vacancy start%';
  assert not exists(select 1 from tenancies where unit_id=target);
  assert exists(select 1 from vacancies where unit_id=target and end_date is null);
  assert (select count(*) from tenants)=tenant_count;
end $$;
select pg_temp.must_fail('select public.sync_tenants(null)','must be an array');
select pg_temp.must_fail('select public.sync_tenants(''[]'')','between 1 and 500');
set request.jwt.claim.is_anonymous='true';
select pg_temp.must_fail('select public.sync_tenants(''[]'')','Sign in required');
set request.jwt.claim.is_anonymous='false';
reset role;
set role anon;
select pg_temp.must_fail('select public.sync_tenants(''[]'')','permission denied');
reset role;
