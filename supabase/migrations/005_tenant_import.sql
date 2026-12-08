begin;

-- The five-column tenant sheet has no contact fields; never invent a phone number.
alter table public.tenants drop constraint tenants_phone_check;
alter table public.tenants add constraint tenants_phone_check
  check (phone = '' or phone ~ '^\+?[0-9 ()-]{7,30}$');

create or replace function public.import_tenants(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  item jsonb;
  result jsonb := '[]'::jsonb;
  row_number integer := 0;
  target public.units;
  apartment_name text;
  flat text;
  flat_type text;
  resident text;
  rent integer;
  start_date date;
begin
  perform public.require_member();
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Import must be an array of tenant rows';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 500 then
    raise exception 'Import must contain between 1 and 500 rows';
  end if;
  -- Use the same lock as move-in/move-out so concurrent imports cannot replace residents.
  perform pg_advisory_xact_lock(170001);
  for item in select value from jsonb_array_elements(p_rows) loop
    row_number := row_number + 1;
    begin
      if jsonb_typeof(item) <> 'object' then raise exception 'Invalid tenant row'; end if;
      resident := trim(item->>'resident_name');
      apartment_name := trim(item->>'apartment_name');
      flat := trim(item->>'flat_number');
      flat_type := trim(item->>'room_type');
      if resident is null or length(resident) not between 1 and 150 or resident !~ '[^[:space:]]'
        then raise exception 'Enter a tenant name between 1 and 150 characters'; end if;
      if apartment_name is null or length(apartment_name) not between 1 and 150 or apartment_name !~ '[^[:space:]]'
        then raise exception 'Enter an apartment name between 1 and 150 characters'; end if;
      if flat is null or length(flat) not between 1 and 50 or flat !~ '[^[:space:]]'
        then raise exception 'Enter a flat number between 1 and 50 characters'; end if;
      if flat_type is null or length(flat_type) not between 1 and 80 or flat_type !~ '[^[:space:]]'
        then raise exception 'Enter a flat type between 1 and 80 characters'; end if;
      rent := (item->>'allotted_rent')::integer;
      if rent is null or rent not between 0 and 10000000 then raise exception 'Enter a valid rent in whole rupees'; end if;
      start_date := (item->>'start_date')::date;
      if start_date is null or start_date < '2000-01-01' or start_date > public.today_ist()
        then raise exception 'Move-in date must be from 2000 through today'; end if;

      select u.* into target from public.units u join public.apartments a on a.id = u.apartment_id
        where lower(trim(a.name)) = lower(apartment_name) and lower(trim(u.flat_number)) = lower(flat)
        for update of u;
      if found then
        if not target.active then raise exception 'This flat is inactive'; end if;
        if exists(select 1 from public.tenancies where unit_id = target.id and end_date is null)
          then raise exception 'This flat is already occupied. Move out its resident in Units before importing a replacement.'; end if;
        if lower(regexp_replace(target.unit_type, '\s', '', 'g')) <> lower(regexp_replace(flat_type, '\s', '', 'g'))
          then raise exception 'Flat Type does not match the existing unit'; end if;
      else
        target.id := public.create_unit(apartment_name, flat, flat_type, rent, start_date);
      end if;
      perform public.move_in(target.id, resident, '', '', start_date, rent, 0);
      result := result || jsonb_build_object('row', row_number, 'ok', true);
    exception when others then
      -- Each failed row rolls back its new apartment, flat, resident and rent records together.
      result := result || jsonb_build_object('row', row_number, 'ok', false, 'error', sqlerrm);
    end;
  end loop;
  return result;
end;
$$;

revoke all on function public.import_tenants(jsonb) from public, anon, authenticated;
grant execute on function public.import_tenants(jsonb) to authenticated, service_role;
notify pgrst, 'reload schema';
commit;
