begin;

-- One shared workspace: all signed-in email accounts have the same access.
create or replace function public.is_signed_in() returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select auth.uid() is not null
  and coalesce(auth.role(), '') = 'authenticated'
  and not coalesce((auth.jwt()->>'is_anonymous')::boolean, false) $$;

-- Retain these names because existing record RPCs and read policies call them.
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select public.is_signed_in() $$;

create or replace function public.require_member() returns void
language plpgsql security definer set search_path = public, pg_temp
as $$ begin
  if not public.is_signed_in() and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
end $$;

create or replace function public.save_settings(p_settings jsonb) returns void language plpgsql security definer set search_path=public, pg_temp as $$
declare previous jsonb;
begin perform public.require_member(); if p_settings->>'notify_email'<>'' and p_settings->>'notify_email' !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Invalid owner email'; end if;
 if coalesce(p_settings->>'telegram_chat_id','')<>'' and p_settings->>'telegram_chat_id' !~ '^-?[0-9]+$' then raise exception 'Invalid Telegram chat ID'; end if;
 select to_jsonb(s) into previous from settings s where id=1;
 update settings set due_day=(p_settings->>'due_day')::integer,overdue_repeat_days=(p_settings->>'overdue_repeat_days')::integer,vacancy_repeat_days=(p_settings->>'vacancy_repeat_days')::integer,vacancy_repeat=(p_settings->>'vacancy_repeat')::boolean,alert_time=(p_settings->>'alert_time')::time,email_enabled=(p_settings->>'email_enabled')::boolean,push_enabled=(p_settings->>'push_enabled')::boolean,telegram_enabled=(p_settings->>'telegram_enabled')::boolean,notify_email=p_settings->>'notify_email',telegram_chat_id=p_settings->>'telegram_chat_id' where id=1;
 insert into audit_log(actor,table_name,action,before_data,after_data) values(auth.uid(),'settings','UPDATE',previous,p_settings); end $$;

create or replace function public.backup_data() returns jsonb language plpgsql stable security definer set search_path=public, pg_temp as $$ begin perform public.require_member(); return jsonb_build_object('apartments',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from apartments snapshot_row),'[]'::jsonb),'units',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from units snapshot_row),'[]'::jsonb),'tenants',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from tenants snapshot_row),'[]'::jsonb),'tenancies',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from tenancies snapshot_row),'[]'::jsonb),'vacancies',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from vacancies snapshot_row),'[]'::jsonb),'rent_records',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from rent_records snapshot_row),'[]'::jsonb),'payments',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from payments snapshot_row),'[]'::jsonb),'settings',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from settings snapshot_row),'[]'::jsonb),'push_subscriptions',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from push_subscriptions snapshot_row),'[]'::jsonb),'notification_log',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from notification_log snapshot_row),'[]'::jsonb),'audit_log',coalesce((select jsonb_agg(to_jsonb(snapshot_row)) from audit_log snapshot_row),'[]'::jsonb)); end $$;

create or replace function public.register_push(p_endpoint text,p_subscription jsonb,p_platform text) returns void language plpgsql security definer set search_path=public, pg_temp as $$ begin perform public.require_member();
 if not public.is_signed_in() then raise exception 'Sign in required' using errcode = '42501'; end if;
 if length(p_endpoint)>4096 or length(p_subscription::text)>16384 then raise exception 'Invalid subscription'; end if;
 insert into push_subscriptions(user_id,endpoint,subscription,platform) values(auth.uid(),p_endpoint,p_subscription,p_platform) on conflict(endpoint) do update set subscription=excluded.subscription,user_id=excluded.user_id,platform=excluded.platform; end $$;

drop policy if exists owner_read on public.push_subscriptions;
drop policy if exists member_read on public.push_subscriptions;
create policy member_read on public.push_subscriptions for select to authenticated
using (public.is_signed_in());

-- Retire role management without deleting historical account grants or audit data.
drop function if exists public.set_user_role(uuid, text);
drop function if exists public.list_members();
drop function if exists public.require_permission(text);
drop function if exists public.has_permission(text);
drop function if exists public.current_app_role();
drop trigger if exists audit_access on public.app_users;
drop function if exists public.audit_access_change();
revoke all on public.app_users from public, anon, authenticated;

revoke all on function public.is_signed_in(), public.is_member(), public.require_member(),
  public.save_settings(jsonb), public.backup_data(), public.register_push(text,jsonb,text)
  from public, anon, authenticated;
grant execute on function public.is_signed_in(), public.is_member(), public.require_member(),
  public.save_settings(jsonb), public.backup_data(), public.register_push(text,jsonb,text)
  to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
