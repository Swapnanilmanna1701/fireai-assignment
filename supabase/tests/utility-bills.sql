-- Disposable database only; today_ist is fixed to 2026-02-07 by acceptance.sql.
set request.jwt.claim.role='authenticated';
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
set role authenticated;
select public.create_unit('Utility test property','101','2BHK',10000,'2026-01-01') as utility_unit \gset
select public.save_electricity_rate(7.25);
select public.save_utility_bill(:'utility_unit','electricity','2026-01-01',123.45,7.25,1,0) as electricity_bill \gset
select public.save_utility_bill(:'utility_unit','water','2026-01-01',null,null,250.50,0) as water_bill \gset
select public.save_utility_bill(:'utility_unit','electricity','2026-02-01',0,7.25,null,0);
do $$ declare old_rents integer; bill uuid; begin
  assert (select electricity_rate=7.25 from settings where id=1);
  assert (select amount=895.01 and consumed_units=123.45 and unit_rate=7.25 from utility_bills where kind='electricity' and month='2026-01-01');
  assert (select amount=250.50 and consumed_units is null and unit_rate is null from utility_bills where kind='water');
  assert (select amount=0 and paid_on is null from utility_bills where kind='electricity' and month='2026-02-01');
  assert jsonb_array_length(public.backup_data()->'utility_bills')=3;
  assert not (public.backup_data() ? 'app_users');
  select count(*) into old_rents from rent_records;
  select id into bill from utility_bills where kind='electricity' and month='2026-01-01';
  perform public.set_utility_payment(bill,1,'2026-02-07','upi','Collected from flat 101');
  assert (select paid_on='2026-02-07' and payment_mode='upi' and version=2 from utility_bills where id=bill);
  assert (select count(*)=old_rents from rent_records), 'Utility payment changed rent records';
  perform public.save_electricity_rate(8.50);
  assert (select amount=895.01 and unit_rate=7.25 from utility_bills where id=bill), 'Default rate changed a past bill';
end $$;
select pg_temp.must_fail(format('select public.save_utility_bill(%L,''electricity'',''2026-01-01'',1,1,null,2)',:'utility_unit'),'Reverse the recorded payment');
select pg_temp.must_fail(format('select public.save_utility_bill(%L,''water'',''2026-01-01'',null,null,500,0)',:'utility_unit'),'This bill changed');
select pg_temp.must_fail(format('select public.set_utility_payment(%L,1,''2026-02-07'',''cash'','''')',:'electricity_bill'),'This bill changed');
select pg_temp.must_fail(format('select public.set_utility_payment(%L,2,null,null,''  '')',:'electricity_bill'),'Enter a reason');
select public.set_utility_payment(:'electricity_bill',2,null,null,'Recorded against wrong flat');
select public.save_utility_bill(:'utility_unit','electricity','2026-01-01',0.15,0.10,null,3);
do $$ begin
  assert (select amount=0.02 and paid_on is null and payment_mode is null and version=4 from utility_bills where kind='electricity' and month='2026-01-01');
  assert exists(select 1 from audit_log where table_name='utility_bills' and action='UPDATE' and before_data->>'paid_on'='2026-02-07' and after_data->>'paid_on' is null), 'Payment reversal lost its history';
end $$;

select pg_temp.must_fail(format('select public.save_utility_bill(%L,''electricity'',''2026-01-02'',1,1,null,0)',:'utility_unit'),'Choose a month');
select pg_temp.must_fail(format('select public.save_utility_bill(%L,''electricity'',''2026-03-01'',1,1,null,0)',:'utility_unit'),'Choose a month');
select pg_temp.must_fail(format('select public.save_utility_bill(%L,''electricity'',''2026-01-01'',-1,1,null,4)',:'utility_unit'),'Enter consumed units');
select pg_temp.must_fail(format('select public.save_utility_bill(%L,''electricity'',''2026-01-01'',1.001,1,null,4)',:'utility_unit'),'Enter consumed units');
select pg_temp.must_fail(format('select public.save_utility_bill(%L,''electricity'',''2026-01-01'',1,0,null,4)',:'utility_unit'),'Enter a positive rate');
select pg_temp.must_fail(format('select public.save_utility_bill(%L,''electricity'',''2026-01-01'',1,null,null,4)',:'utility_unit'),'Enter a positive rate');
select pg_temp.must_fail(format('select public.save_utility_bill(%L,''electricity'',''2026-01-01'',10000000,10000,null,4)',:'utility_unit'),'Enter an amount');
select pg_temp.must_fail(format('select public.save_utility_bill(%L,''water'',''2026-01-01'',null,null,1.001,1)',:'utility_unit'),'Enter an amount');
select pg_temp.must_fail(format('select public.save_utility_bill(%L,''water'',''2026-01-01'',1,1,1,1)',:'utility_unit'),'Water bills use an amount');
select pg_temp.must_fail(format('select public.set_utility_payment(%L,1,''2026-02-08'',''cash'','''')',:'water_bill'),'Payment date');
select pg_temp.must_fail(format('select public.set_utility_payment(%L,1,''2026-02-07'',''other'','''')',:'water_bill'),'Choose cash');
select pg_temp.must_fail(format('select public.set_utility_payment(%L,1,null,null,''not paid'')',:'water_bill'),'no payment to reverse');
select pg_temp.must_fail('select public.save_electricity_rate(1.001)','Enter a positive rate');
select pg_temp.must_fail('select public.save_electricity_rate(null)','Enter a positive rate');
select pg_temp.must_fail('select public.save_electricity_rate(''NaN'')','Enter a positive rate');
select pg_temp.must_fail('update utility_bills set amount=0','permission denied');
select pg_temp.must_fail('delete from utility_bills','permission denied');

set request.jwt.claim.sub='';
do $$ begin assert (select count(*)=0 from utility_bills); end $$;
select pg_temp.must_fail('select public.save_electricity_rate(7.25)','Sign in required');
select pg_temp.must_fail(format('select public.set_utility_payment(%L,1,''2026-02-07'',''cash'','''')',:'water_bill'),'Sign in required');
select pg_temp.must_fail(format('select public.save_utility_bill(%L,''water'',''2026-01-01'',null,null,500,1)',:'utility_unit'),'Sign in required');
reset role;
set role anon;
select pg_temp.must_fail('select * from utility_bills','permission denied');
select pg_temp.must_fail('select public.save_electricity_rate(7.25)','permission denied');
reset role;
