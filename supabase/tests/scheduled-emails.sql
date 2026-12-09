-- Disposable database only. No provider calls are made.
begin;
create or replace function public.today_ist() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
set request.jwt.claim.role='authenticated';
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
set request.jwt.claim.is_anonymous='false';
select date_trunc('month',now() at time zone 'Asia/Kolkata')::date as schedule_month \gset
select public.create_unit('Scheduled email tests','001','1BHK',8000,:'schedule_month') as schedule_unit \gset
select public.move_in(:'schedule_unit','Schedule resident','9000000000','scheduled@example.test',:'schedule_month',8000,0);
select tenant_id as schedule_tenant from tenancies where unit_id=:'schedule_unit' and end_date is null \gset
select public.save_tenant_reminder_contact(:'schedule_tenant','9000000000','scheduled@example.test',true,false);
select public.ensure_rents();
select jsonb_build_array(jsonb_build_object('unit_id',:'schedule_unit','tenant_id',:'schedule_tenant')) as schedule_recipients \gset
update settings set email_scheduler_checked_at=null where id=1;
set role authenticated;
select pg_temp.must_fail(format('select schedule_tenant_emails(''11111111-1111-4111-8111-111111111111'',%L,now()+interval ''10 days'',%L)',:'schedule_month',:'schedule_recipients'),'scheduler is not connected');
reset role;
update settings set email_scheduler_checked_at=now() where id=1;
set role authenticated;
select pg_temp.must_fail(format('select schedule_tenant_emails(''11111111-1111-4111-8111-111111111111'',%L,now()-interval ''1 minute'',%L)',:'schedule_month',:'schedule_recipients'),'future date');
select pg_temp.must_fail(format('select schedule_tenant_emails(''11111111-1111-4111-8111-111111111111'',%L,''infinity'',%L)',:'schedule_month',:'schedule_recipients'),'future date');
select pg_temp.must_fail(format('select schedule_tenant_emails(''11111111-1111-4111-8111-111111111111'',%L,now()+interval ''10 days'',''[]'')',:'schedule_month'),'between 1 and 500');
select pg_temp.must_fail(format('select schedule_tenant_emails(''11111111-1111-4111-8111-111111111111'',%L,now()+interval ''10 days'',''[{"unit_id":null,"tenant_id":null}]'')',:'schedule_month'),'Recipient details changed');
select public.schedule_tenant_emails('11111111-1111-4111-8111-111111111111',:'schedule_month',now()+interval '10 days',:'schedule_recipients');
select public.schedule_tenant_emails('11111111-1111-4111-8111-111111111111',:'schedule_month',now()+interval '10 days',:'schedule_recipients');
do $$ begin
  assert (select count(*)=1 from scheduled_tenant_emails where batch_id='11111111-1111-4111-8111-111111111111'), 'Retry duplicated a schedule';
  assert jsonb_array_length(public.backup_data()->'scheduled_tenant_emails')=1, 'Schedule missing from backup';
  assert exists(select 1 from audit_log where table_name='scheduled_tenant_emails' and action='INSERT');
end $$;
select pg_temp.must_fail(format('select schedule_tenant_emails(''22222222-2222-4222-8222-222222222222'',%L,now()+interval ''11 days'',%L)',:'schedule_month',:'schedule_recipients'),'already have pending');
select pg_temp.must_fail('update scheduled_tenant_emails set status=''sent''','permission denied');
select pg_temp.must_fail('select claim_scheduled_tenant_email()','permission denied');
select public.cancel_scheduled_emails('11111111-1111-4111-8111-111111111111');
do $$ begin assert (select status='cancelled' from scheduled_tenant_emails where batch_id='11111111-1111-4111-8111-111111111111'); end $$;
select public.schedule_tenant_emails('22222222-2222-4222-8222-222222222222',:'schedule_month',now()+interval '11 days',:'schedule_recipients');
reset role;
set request.jwt.claim.role='service_role';
set role service_role;
do $$ begin assert not exists(select 1 from claim_scheduled_tenant_email()), 'Claimed future or cancelled email'; end $$;
update scheduled_tenant_emails set scheduled_at=now()-interval '1 minute' where batch_id='22222222-2222-4222-8222-222222222222';
do $$ begin
  assert (select count(*)=1 from claim_scheduled_tenant_email()), 'Due email was not claimed';
  assert not exists(select 1 from claim_scheduled_tenant_email()), 'Claimed the same email twice';
end $$;
reset role;
set request.jwt.claim.role='authenticated';
set role authenticated;
do $$ begin assert cancel_scheduled_emails('22222222-2222-4222-8222-222222222222')=0, 'Cancelled an active submission'; end $$;
reset role;
set request.jwt.claim.role='service_role';
set role service_role;
update scheduled_tenant_emails set claimed_at=now()-interval '11 minutes' where status='sending';
select public.claim_scheduled_tenant_email();
do $$ begin assert (select status='failed' and error like '%Sent folder%' from scheduled_tenant_emails where batch_id='22222222-2222-4222-8222-222222222222'); end $$;
reset role;
set role anon;
select pg_temp.must_fail('select * from scheduled_tenant_emails','permission denied');
select pg_temp.must_fail('select cancel_scheduled_emails(''11111111-1111-4111-8111-111111111111'')','permission denied');
select pg_temp.must_fail('select claim_scheduled_tenant_email()','permission denied');
reset role;
set request.jwt.claim.role='authenticated';
set request.jwt.claim.sub='';
set role authenticated;
do $$ begin assert not exists(select 1 from scheduled_tenant_emails), 'Unauthenticated schedule read'; end $$;
select pg_temp.must_fail('select cancel_scheduled_emails(''11111111-1111-4111-8111-111111111111'')','Sign in required');
reset role;
rollback;
