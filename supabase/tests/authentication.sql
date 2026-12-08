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
select public.create_apartment('  Empty standalone property  ');
do $$ begin
  assert (select count(*)=1 from public.apartments where name='Empty standalone property');
  assert not exists(select 1 from public.units u join public.apartments a on a.id=u.apartment_id where a.name='Empty standalone property');
  assert exists(select 1 from public.audit_log l join public.apartments a on a.id=l.row_id where a.name='Empty standalone property' and l.table_name='apartments' and l.action='INSERT');
end $$;
select pg_temp.must_fail('select public.create_apartment(''empty standalone property'')','already exists');
select pg_temp.must_fail('select public.create_apartment(''   '')','Enter an apartment name');
select pg_temp.must_fail('select public.create_apartment(null)','Enter an apartment name');
select pg_temp.must_fail('select public.create_apartment(repeat(''x'',151))','Enter an apartment name');
select public.create_unit('Empty standalone property','A1','1BHK',8000,'2026-02-01');
do $$ begin
  assert (select count(*)=1 from public.apartments where name='Empty standalone property');
  assert (select count(*)=1 from public.units u join public.apartments a on a.id=u.apartment_id where a.name='Empty standalone property');
end $$;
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
select pg_temp.must_fail('select public.create_apartment(''Denied'')','Sign in required');
select pg_temp.must_fail('select public.backup_data()','Sign in required');
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
set request.jwt.claim.is_anonymous='true';
do $$ begin
  assert not public.is_signed_in();
  assert (select count(*)=0 from units);
end $$;
select pg_temp.must_fail('select public.save_settings(''{}''::jsonb)','Sign in required');
select pg_temp.must_fail('select public.create_apartment(''Denied'')','Sign in required');
select pg_temp.must_fail('select public.register_push(''test'',''{}''::jsonb,''web'')','Sign in required');
set request.jwt.claim.is_anonymous='false';
reset role;
set role anon;
set request.jwt.claim.role='anon';
set request.jwt.claim.sub='';
select pg_temp.must_fail('select * from public.units','permission denied');
select pg_temp.must_fail('select public.backup_data()','permission denied');
select pg_temp.must_fail('select public.save_settings(''{}''::jsonb)','permission denied');
select pg_temp.must_fail('select public.create_apartment(''Denied'')','permission denied');
reset role;
set role service_role;
set request.jwt.claim.role='service_role';
select public.ensure_rents();
reset role;
