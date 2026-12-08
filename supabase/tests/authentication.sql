-- Continues after acceptance.sql in a disposable cluster, never on real data.
set request.jwt.claim.role='authenticated';
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
set role authenticated;
do $$ begin
  assert public.is_signed_in();
  assert (select count(*) > 0 from units);
  assert to_regprocedure('public.current_app_role()') is null;
  assert to_regprocedure('public.set_user_role(uuid,text)') is null;
  assert to_regprocedure('public.list_members()') is null;
  assert not (public.backup_data() ? 'app_users');
  assert (public.backup_data() ? 'payments');
end $$;
select public.save_settings((select to_jsonb(s) from public.settings s where id=1));
select public.register_push('https://fcm.googleapis.com/fcm/send/test', '{"endpoint":"https://fcm.googleapis.com/fcm/send/test"}'::jsonb, 'web');
select public.create_unit('Authentication test property','S1','Small unit',8000,'2026-02-01');
select pg_temp.must_fail('select * from public.app_users','permission denied');
select pg_temp.must_fail('update public.payments set amount=0','permission denied');
select pg_temp.must_fail('select claim_notification(''x'',''email'',array[''overdue''])','permission denied');

-- No subject or an anonymous Auth account must not receive shared records.
set request.jwt.claim.sub='';
do $$ begin
  assert not public.is_signed_in();
  assert (select count(*)=0 from units);
end $$;
select pg_temp.must_fail('select public.ensure_rents()','Sign in required');
select pg_temp.must_fail('select public.backup_data()','Sign in required');
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
set request.jwt.claim.is_anonymous='true';
do $$ begin
  assert not public.is_signed_in();
  assert (select count(*)=0 from units);
end $$;
select pg_temp.must_fail('select public.save_settings(''{}''::jsonb)','Sign in required');
select pg_temp.must_fail('select public.register_push(''test'',''{}''::jsonb,''web'')','Sign in required');
set request.jwt.claim.is_anonymous='false';
reset role;
set role anon;
set request.jwt.claim.role='anon';
set request.jwt.claim.sub='';
select pg_temp.must_fail('select * from public.units','permission denied');
select pg_temp.must_fail('select public.backup_data()','permission denied');
select pg_temp.must_fail('select public.save_settings(''{}''::jsonb)','permission denied');
reset role;
set role service_role;
set request.jwt.claim.role='service_role';
select public.ensure_rents();
reset role;
