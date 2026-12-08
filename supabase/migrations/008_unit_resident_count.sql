begin;

-- Keep the sheet's recorded headcount separate from tenancy-based occupancy.
alter table public.units add column if not exists resident_count integer
  check (resident_count >= 0);

create or replace function public.import_units(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare row jsonb; u uuid; result jsonb='[]'::jsonb; row_num integer=0;
begin
  perform public.require_member();
  if p_rows is null or jsonb_typeof(p_rows)<>'array' then
    raise exception 'Import must be an array of at most 500 rows';
  end if;
  if jsonb_array_length(p_rows)>500 then raise exception 'Import must contain at most 500 rows'; end if;
  for row in select * from jsonb_array_elements(p_rows) loop
    row_num:=row_num+1;
    begin
      if row ? 'resident_count' and (row->>'resident_count' is null or row->>'resident_count' !~ '^[0-9]+$') then
        raise exception 'Resident count must be a non-negative whole number';
      end if;
      u:=public.create_unit(row->>'apartment_name',row->>'flat_number',row->>'room_type',(row->>'allotted_rent')::integer,(row->>'start_date')::date);
      if row ? 'resident_count' then
        update public.units set resident_count=(row->>'resident_count')::integer where id=u;
      end if;
      if nullif(trim(row->>'resident_name'),'') is not null then
        perform public.move_in(u,row->>'resident_name',row->>'phone',coalesce(row->>'email',''),(row->>'start_date')::date,(row->>'allotted_rent')::integer,0);
      end if;
      result:=result||jsonb_build_object('row',row_num,'id',u,'ok',true);
    exception when others then
      result:=result||jsonb_build_object('row',row_num,'ok',false,'error',case when sqlstate='23505' then 'Duplicate apartment and flat number' else sqlerrm end);
    end;
  end loop;
  return result;
end $$;

revoke all on function public.import_units(jsonb) from public,anon,authenticated;
grant execute on function public.import_units(jsonb) to authenticated,service_role;
notify pgrst, 'reload schema';
commit;
