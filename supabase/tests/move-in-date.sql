-- Disposable database only; the acceptance clock is 2026-02-07.
reset role;
set request.jwt.claim.role='authenticated';
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
set request.jwt.claim.is_anonymous='false';
do $$
declare u uuid; te uuid; resident uuid; january uuid; payment uuid; v uuid; extra_v uuid;
  historical_unit uuid; historical_te uuid; before_failure jsonb;
begin
  u:=public.create_unit('Move-in date test','001','2BHK',10000,'2026-01-15');
  perform public.move_in(u,'Date test resident','9000000000','','2026-01-20',10000,0);
  select id,tenant_id into te,resident from tenancies where unit_id=u and end_date is null;
  select id into v from vacancies where unit_id=u and end_date='2026-01-20';
  select id into january from rent_records where tenancy_id=te and month='2026-01-01';
  assert exists(select 1 from rent_records where id=january and amount_due=10000), 'A January 20 move-in must owe the full January rent';
  perform public.edit_rent_record(january,11000);
  update units set allotted_rent=15000 where id=u;
  perform public.save_utility_bill(u,'water','2026-01-01',null,null,250);
  perform public.edit_move_in_date(te,'2025-12-10','2026-01-20');
  assert exists(select 1 from tenancies where id=te and start_date='2025-12-10');
  assert exists(select 1 from rent_records where tenancy_id=te and month='2025-12-01' and amount_due=10000);
  assert exists(select 1 from rent_records where id=january and amount_due=11000);
  assert exists(select 1 from vacancies where id=v and start_date='2025-12-10' and end_date='2025-12-10' and days_vacant=0 and estimated_loss=0);
  assert exists(select 1 from units where id=u and allotted_rent=15000);
  assert exists(select 1 from utility_bills where unit_id=u and kind='water' and amount=250);
  assert exists(select 1 from audit_log where table_name='tenancies' and row_id=te and before_data->>'start_date'='2026-01-20' and after_data->>'start_date'='2025-12-10');

  perform public.edit_move_in_date(te,'2026-01-15','2025-12-10');
  assert not exists(select 1 from rent_records where tenancy_id=te and month='2025-12-01');
  assert exists(select 1 from vacancies where id=v and end_date='2026-01-15' and days_vacant=36 and estimated_loss=12000);
  payment:=public.save_payment(january,100,'2026-01-20','cash','','',gen_random_uuid());
  before_failure:=public.backup_data();
  perform pg_temp.must_fail(format('select public.edit_move_in_date(%L,''2026-02-01'',''2026-01-15'')',te),'payment history');
  assert public.backup_data()=before_failure;
  perform public.void_payment(payment,'Test reversal');
  perform pg_temp.must_fail(format('select public.edit_move_in_date(%L,''2026-02-01'',''2026-01-15'')',te),'payment history');
  perform public.edit_move_in_date(te,'2026-01-10','2026-01-15');
  assert exists(select 1 from rent_records where id=january and amount_due=11000);
  assert exists(select 1 from payments where id=payment and rent_record_id=january);
  perform pg_temp.must_fail(format('select public.edit_move_in_date(%L,''2026-01-11'',''2026-01-15'')',te),'date changed');
  perform pg_temp.must_fail(format('select public.edit_move_in_date(%L,''2026-02-08'',''2026-01-10'')',te),'through today');
  perform pg_temp.must_fail(format('select public.edit_move_in_date(%L,null,''2026-01-10'')',te),'through today');

  insert into tenancies(unit_id,tenant_id,start_date,end_date,rent_amount)
    values(u,resident,'2025-11-01','2025-11-20',10000);
  perform pg_temp.must_fail(format('select public.edit_move_in_date(%L,''2025-11-19'',''2026-01-10'')',te),'overlaps');
  insert into vacancies(unit_id,start_date,end_date,rent_at_start) values(u,'2026-01-10','2026-01-10',10000) returning id into extra_v;
  perform pg_temp.must_fail(format('select public.edit_move_in_date(%L,''2026-01-09'',''2026-01-10'')',te),'ambiguous');
  delete from vacancies where id=extra_v;

  historical_unit:=public.create_unit('Move-in date test','002','1BHK',8000,'2026-01-01');
  perform public.move_in(historical_unit,'Past date resident','9000000001','','2026-01-05',8000,0);
  select id into historical_te from tenancies where unit_id=historical_unit and end_date is null;
  perform public.move_out(historical_unit,'2026-02-05');
  perform pg_temp.must_fail(format('select public.edit_move_in_date(%L,''2026-02-06'',''2026-01-05'')',historical_te),'move-out');
  perform public.edit_move_in_date(historical_te,'2026-02-01','2026-01-05');
  assert exists(select 1 from tenancies where id=historical_te and start_date='2026-02-01' and end_date='2026-02-05');
  assert not exists(select 1 from rent_records where tenancy_id=historical_te and month='2026-01-01');
  assert exists(select 1 from rent_records where tenancy_id=historical_te and month='2026-02-01' and amount_due=8000);
  assert exists(select 1 from vacancies where unit_id=historical_unit and start_date='2026-02-05' and end_date is null);
  perform pg_temp.must_fail('select public.edit_move_in_date(gen_random_uuid(),''2026-01-01'',''2026-01-01'')','not found');
end $$;
set role authenticated;
set request.jwt.claim.is_anonymous='true';
select pg_temp.must_fail('select public.edit_move_in_date(gen_random_uuid(),''2026-01-01'',''2026-01-01'')','Sign in required');
set request.jwt.claim.is_anonymous='false';
select pg_temp.must_fail('select public.edit_move_in_date(gen_random_uuid(),''2026-01-01'',''2026-01-01'')','not found');
reset role;
set role anon;
select pg_temp.must_fail('select public.edit_move_in_date(gen_random_uuid(),''2026-01-01'',''2026-01-01'')','permission denied');
reset role;
