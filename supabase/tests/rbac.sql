-- Continues in the same disposable cluster after acceptance.sql.
set request.jwt.claim.role='authenticated';
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000001';
set role authenticated;
select public.register_push('https://fcm.googleapis.com/fcm/send/test', '{"endpoint":"https://fcm.googleapis.com/fcm/send/test"}'::jsonb, 'web');
do $$ begin
  assert public.current_app_role()='owner';
  assert public.has_permission('access');
  assert not public.has_permission('unknown');
end $$;
select pg_temp.must_fail('select public.set_user_role(''00000000-0000-4000-8000-000000000001'',null)','last owner');
select pg_temp.must_fail('select public.set_user_role(''00000000-0000-4000-8000-000000000001'',''admin'')','last owner');
select public.set_user_role('00000000-0000-4000-8000-000000000002','admin');
do $$ begin
 assert jsonb_array_length(public.list_members())=2;
 assert (public.backup_data() ? 'payments');
 assert exists(select 1 from audit_log where table_name='app_users' and action='INSERT');
end $$;
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
do $$ begin
 assert public.current_app_role()='admin';
 assert (select count(*)=0 from public.push_subscriptions);
 assert public.has_permission('records');
 assert not public.has_permission('settings');
 assert not public.has_permission('access');
 assert not public.has_permission('notifications');
 assert not public.has_permission('backup');
end $$;
select public.ensure_rents();
select public.create_unit('RBAC test property','R1','Small unit',8000,'2026-02-01');
select pg_temp.must_fail('select public.save_settings(''{}''::jsonb)','role does not allow');
select pg_temp.must_fail('select public.backup_data()','role does not allow');
select pg_temp.must_fail('select public.list_members()','role does not allow');
select pg_temp.must_fail('select public.set_user_role(''00000000-0000-4000-8000-000000000002'',''owner'')','role does not allow');
select pg_temp.must_fail('update public.app_users set role=''owner''','permission denied');
select pg_temp.must_fail('select public.register_push(''https://example.test'',''{}''::jsonb,''web'')','role does not allow');
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000001';
select public.set_user_role('00000000-0000-4000-8000-000000000002','owner');
select public.set_user_role('00000000-0000-4000-8000-000000000001','admin');
select pg_temp.must_fail('select public.list_members()','role does not allow');
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
select public.set_user_role('00000000-0000-4000-8000-000000000001',null);
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000001';
do $$ begin
 assert public.current_app_role() is null;
 assert not public.has_permission('records');
 assert (select count(*)=0 from public.units);
end $$;
select pg_temp.must_fail('select public.ensure_rents()','Access denied');
reset role;
set role anon;
select pg_temp.must_fail('select public.current_app_role()','permission denied');
select pg_temp.must_fail('select public.set_user_role(''00000000-0000-4000-8000-000000000001'',''owner'')','permission denied');
reset role;
