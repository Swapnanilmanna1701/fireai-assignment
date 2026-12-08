begin;
alter table public.tenants add column reminder_email boolean not null default false;
alter table public.tenants add column reminder_whatsapp boolean not null default false;
alter table public.settings add column tenant_reminders_enabled boolean not null default false;
alter table public.settings add column tenant_reminders_repeat boolean not null default false;
alter table public.notification_log drop constraint notification_log_channel_check;
alter table public.notification_log add constraint notification_log_channel_check check (channel in ('email','push','telegram','tenant_email','tenant_whatsapp'));
alter table public.notification_log drop constraint notification_log_attempts_check;
alter table public.notification_log add constraint notification_log_attempts_check check (attempts between 1 and 31);
alter table public.notification_log add column recipient_tenant_id uuid references public.tenants(id);
alter table public.notification_log add column recipient_unit_id uuid references public.units(id);
alter table public.notification_log add column billing_month date;
alter table public.notification_log add column provider_message_id text;

create function public.save_tenant_reminder_contact(p_tenant uuid,p_phone text,p_email text,p_email_enabled boolean,p_whatsapp_enabled boolean) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform public.require_member();
  if p_email_enabled is null or p_whatsapp_enabled is null then raise exception 'Choose reminder channels'; end if;
  if p_phone is null or length(p_phone)>30 or (p_phone<>'' and p_phone !~ '^\+?[0-9 ()-]{7,30}$') then raise exception 'Enter a valid phone number'; end if;
  if p_email is null or length(p_email)>254 or (p_email<>'' and p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'Enter a valid email'; end if;
  if p_email_enabled and p_email='' then raise exception 'An email address is required for email reminders'; end if;
  if p_whatsapp_enabled and regexp_replace(p_phone,'[ ()-]','','g') !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'WhatsApp requires a phone number with country code'; end if;
  update public.tenants set phone=trim(p_phone),email=nullif(trim(p_email),''),reminder_email=p_email_enabled,reminder_whatsapp=p_whatsapp_enabled where id=p_tenant;
  if not found then raise exception 'Tenant not found'; end if;
end $$;

create function public.save_tenant_reminder_settings(p_enabled boolean,p_repeat boolean) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare previous jsonb;
begin
  perform public.require_member();
  if p_enabled is null or p_repeat is null then raise exception 'Choose reminder settings'; end if;
  select to_jsonb(s) into previous from public.settings s where id=1 for update;
  update public.settings set tenant_reminders_enabled=p_enabled,tenant_reminders_repeat=p_repeat where id=1;
  insert into public.audit_log(actor,table_name,action,before_data,after_data) values(auth.uid(),'settings','UPDATE',previous,(select to_jsonb(s) from settings s where id=1));
end $$;

revoke all on function public.save_tenant_reminder_contact(uuid,text,text,boolean,boolean),public.save_tenant_reminder_settings(boolean,boolean) from public,anon,authenticated;
grant execute on function public.save_tenant_reminder_contact(uuid,text,text,boolean,boolean),public.save_tenant_reminder_settings(boolean,boolean) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
