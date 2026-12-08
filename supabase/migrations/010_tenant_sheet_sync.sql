begin;

create function public.sync_tenants(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  item jsonb; result jsonb:='[]'; row_number integer:=0;
  target public.units; current_tenancy public.tenancies; current_tenant public.tenants;
  resident text; input_phone text; input_email text; joined date; seen uuid[]:='{}';
begin
  perform public.require_member();
  if p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception 'Import must be an array of tenant rows'; end if;
  if jsonb_array_length(p_rows) not between 1 and 500 then raise exception 'Import must contain between 1 and 500 rows'; end if;
  perform pg_advisory_xact_lock(170001);
  for item in select value from jsonb_array_elements(p_rows) loop
    row_number:=row_number+1;
    begin
      if jsonb_typeof(item)<>'object' then raise exception 'Invalid tenant row'; end if;
      resident:=trim(item->>'resident_name');
      input_phone:=trim(item->>'phone'); input_email:=trim(item->>'email');
      if resident is null or length(resident) not between 1 and 150 or resident !~ '[^[:space:]]' then raise exception 'Enter a tenant name between 1 and 150 characters'; end if;
      if input_phone is null or (input_phone<>'' and input_phone !~ '^\+[1-9][0-9]{7,14}$') then raise exception 'Enter a phone number with country code'; end if;
      if input_email is null or length(input_email)>254 or (input_email<>'' and input_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'Enter a valid email address'; end if;
      if coalesce(item->>'start_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Use YYYY-MM-DD for Date of Join'; end if;
      joined:=(item->>'start_date')::date;
      if joined<'2000-01-01' or joined>public.today_ist() then raise exception 'Date of Join must be from 2000 through today'; end if;
      select u.* into target from public.units u join public.apartments a on a.id=u.apartment_id
        where u.id=(item->>'unit_id')::uuid
          and lower(trim(a.name))=lower(trim(item->>'apartment_name'))
          and lower(trim(u.flat_number))=lower(trim(item->>'flat_number')) for update of u;
      if not found then raise exception 'Flat not found. Add or import it in Units first, then refresh.'; end if;
      if not target.active then raise exception 'This flat is inactive'; end if;
      if target.id=any(seen) then raise exception 'Duplicate apartment and flat number in this CSV'; end if;
      seen:=array_append(seen,target.id);
      if not(item ? 'expected_tenancy_id') then raise exception 'Refresh the import preview before saving'; end if;
      select * into current_tenancy from public.tenancies where unit_id=target.id and end_date is null for update;
      if current_tenancy.id is distinct from (item->>'expected_tenancy_id')::uuid then
        raise exception 'Occupancy changed. Refresh and review this flat before importing.';
      end if;
      if current_tenancy.id is not null then
        select * into current_tenant from public.tenants where id=current_tenancy.tenant_id for update;
        if lower(trim(current_tenant.full_name))<>lower(resident) then
          raise exception 'This flat has a different resident. Move out its resident in Units before importing a replacement.';
        end if;
        if joined<>current_tenancy.start_date then raise exception 'Keep the existing Date of Join to preserve rent history'; end if;
        update public.tenants set full_name=resident,
          phone=coalesce(nullif(input_phone,''),current_tenant.phone),
          email=coalesce(nullif(input_email,''),current_tenant.email)
          where id=current_tenant.id;
      else
        -- The unit is the source of rent and type; never take financial values from this sheet.
        perform public.move_in(target.id,resident,input_phone,input_email,joined,target.allotted_rent,0);
      end if;
      result:=result||jsonb_build_object('row',row_number,'ok',true);
    exception when others then
      result:=result||jsonb_build_object('row',row_number,'ok',false,'error',sqlerrm);
    end;
  end loop;
  return result;
end $$;

revoke all on function public.sync_tenants(jsonb) from public,anon,authenticated;
grant execute on function public.sync_tenants(jsonb) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
