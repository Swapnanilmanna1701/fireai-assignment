begin;

create function public.delete_apartment(p_apartment uuid, p_confirm_name text) returns void
language plpgsql security definer set search_path=public,pg_temp set lock_timeout='10s' as $$
declare
  apartment_name text;
  unit_ids uuid[];
  rent_ids uuid[];
  tenant_ids uuid[];
  vacancy_ids uuid[];
begin
  perform public.require_member();
  perform pg_advisory_xact_lock(170001);
  -- Keep the deletion scope stable while imports, payments and reminder jobs write.
  lock table public.apartments,public.units,public.tenants,public.tenancies,
    public.vacancies,public.rent_records,public.payments,public.utility_bills,
    public.notification_log,public.audit_log in share row exclusive mode;
  select name into apartment_name from public.apartments where id=p_apartment;
  if not found then raise exception 'Apartment no longer exists. Refresh your records.'; end if;
  if p_confirm_name is null or trim(p_confirm_name)<>apartment_name then
    raise exception 'Type the apartment name exactly to confirm deletion';
  end if;

  -- Include historical snapshots so previously removed records are cleared too.
  select coalesce(array_agg(id),'{}'::uuid[]) into unit_ids from (
    select id from public.units where apartment_id=p_apartment
    union select a.row_id from public.audit_log a where a.table_name='units'
      and (a.before_data->>'apartment_id'=p_apartment::text or a.after_data->>'apartment_id'=p_apartment::text)
      and not exists(select 1 from public.units u where u.id=a.row_id and u.apartment_id<>p_apartment)
  ) scoped where id is not null;
  select coalesce(array_agg(id),'{}'::uuid[]) into rent_ids from (
    select id from public.rent_records where unit_id=any(unit_ids)
    union select row_id from public.audit_log where table_name='rent_records'
      and (before_data->>'unit_id'=any(unit_ids::text[]) or after_data->>'unit_id'=any(unit_ids::text[]))
  ) scoped where id is not null;
  select coalesce(array_agg(id),'{}'::uuid[]) into vacancy_ids from (
    select id from public.vacancies where unit_id=any(unit_ids)
    union select row_id from public.audit_log where table_name='vacancies'
      and (before_data->>'unit_id'=any(unit_ids::text[]) or after_data->>'unit_id'=any(unit_ids::text[]))
  ) scoped where id is not null;
  select coalesce(array_agg(id),'{}'::uuid[]) into tenant_ids from (
    select tenant_id as id from public.tenancies where unit_id=any(unit_ids)
    union select (before_data->>'tenant_id')::uuid from public.audit_log
      where table_name='tenancies' and before_data->>'unit_id'=any(unit_ids::text[])
    union select (after_data->>'tenant_id')::uuid from public.audit_log
      where table_name='tenancies' and after_data->>'unit_id'=any(unit_ids::text[])
  ) t where id is not null
    and not exists(select 1 from public.tenancies te where te.tenant_id=t.id and not(te.unit_id=any(unit_ids)));

  delete from public.notification_log n
    where n.recipient_unit_id=any(unit_ids) or n.recipient_tenant_id=any(tenant_ids)
    or exists(select 1 from unnest(n.subject_keys) s(key)
      where (split_part(s.key,':',1)='vacancy' and split_part(s.key,':',2)=any(vacancy_ids::text[]))
         or (split_part(s.key,':',1)='tenant-bill' and split_part(s.key,':',2)=any(unit_ids::text[])));
  delete from public.payments where rent_record_id=any(rent_ids);
  delete from public.utility_bills where unit_id=any(unit_ids);
  delete from public.rent_records where unit_id=any(unit_ids);
  delete from public.vacancies where unit_id=any(unit_ids);
  delete from public.tenancies where unit_id=any(unit_ids);
  delete from public.units where apartment_id=p_apartment;
  delete from public.tenants where id=any(tenant_ids);
  delete from public.apartments where id=p_apartment;

  -- Delete triggers create snapshots; remove those along with earlier history.
  delete from public.audit_log a where
    (a.table_name='apartments' and a.row_id=p_apartment)
    or (a.table_name='units' and a.row_id=any(unit_ids))
    or (a.table_name='tenants' and a.row_id=any(tenant_ids))
    or (a.table_name in ('tenancies','vacancies','rent_records','utility_bills')
      and (a.before_data->>'unit_id'=any(unit_ids::text[]) or a.after_data->>'unit_id'=any(unit_ids::text[])))
    or (a.table_name='payments'
      and (a.before_data->>'rent_record_id'=any(rent_ids::text[]) or a.after_data->>'rent_record_id'=any(rent_ids::text[])));
end $$;

revoke all on function public.delete_apartment(uuid,text) from public,anon,authenticated;
grant execute on function public.delete_apartment(uuid,text) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
