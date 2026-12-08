-- Disposable database only, after the other acceptance checks.
set request.jwt.claim.role='authenticated';
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
set request.jwt.claim.is_anonymous='false';
set role authenticated;
select id as reminder_tenant from public.tenants order by id limit 1 \gset
select public.save_tenant_reminder_contact(:'reminder_tenant','+91 98765 43210','resident@example.test',true,true);
do $$ begin
  assert exists(select 1 from tenants where email='resident@example.test' and reminder_email and reminder_whatsapp);
  assert exists(select 1 from audit_log where table_name='tenants' and after_data->>'email'='resident@example.test');
end $$;
select public.save_tenant_reminder_settings(true,false);
do $$ begin
  assert (select tenant_reminders_enabled and not tenant_reminders_repeat from settings where id=1);
  assert exists(select 1 from audit_log where table_name='settings' and after_data->>'tenant_reminders_enabled'='true');
  assert (public.backup_data()->'settings'->0->>'tenant_reminders_enabled')='true';
end $$;
select pg_temp.must_fail(format('select public.save_tenant_reminder_contact(%L,''9876543210'','''',false,true)',:'reminder_tenant'),'country code');
select pg_temp.must_fail(format('select public.save_tenant_reminder_contact(%L,'''','''',true,false)',:'reminder_tenant'),'email address is required');
select pg_temp.must_fail(format('select public.save_tenant_reminder_contact(%L,'''',''bad-email'',false,false)',:'reminder_tenant'),'valid email');
select pg_temp.must_fail('select public.save_tenant_reminder_settings(null,false)','Choose reminder settings');
select pg_temp.must_fail('select public.save_tenant_reminder_contact(''00000000-0000-4000-8000-999999999999'','''','''',false,false)','Tenant not found');
select pg_temp.must_fail('select public.claim_notification(''tenant-test'',''tenant_email'',array[''tenant-test''],1)','permission denied');
select public.save_tenant_reminder_contact(:'reminder_tenant','','',false,false);
select public.save_tenant_reminder_settings(false,false);
set request.jwt.claim.sub='';
select pg_temp.must_fail('select public.save_tenant_reminder_settings(true,true)','Sign in required');
select pg_temp.must_fail(format('select public.save_tenant_reminder_contact(%L,'''','''',false,false)',:'reminder_tenant'),'Sign in required');
reset role;
set role anon;
select pg_temp.must_fail('select public.save_tenant_reminder_settings(true,true)','permission denied');
reset role;
set request.jwt.claim.role='service_role';
set role service_role;
do $$ declare first_claim uuid; begin
  first_claim:=public.claim_notification('tenant-test','tenant_whatsapp',array['tenant-test'],3);
  assert first_claim is not null;
  assert public.claim_notification('tenant-test','tenant_whatsapp',array['tenant-test'],3) is null;
  assert public.claim_notification('tenant-test-email','tenant_email',array['tenant-test'],31) is not null;
end $$;
reset role;
