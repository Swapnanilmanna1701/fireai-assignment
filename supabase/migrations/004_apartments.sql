begin;

create or replace function public.create_apartment(p_name text) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare apartment_id uuid;
begin
  perform public.require_member();
  if p_name is null or length(trim(p_name)) not between 1 and 150 or p_name !~ '[^[:space:]]' then
    raise exception 'Enter an apartment name between 1 and 150 characters' using errcode = '22023';
  end if;
  insert into public.apartments(name) values(trim(p_name)) returning id into apartment_id;
  return apartment_id;
exception when unique_violation then
  raise exception 'An apartment with this name already exists' using errcode = '23505';
end;
$$;

revoke all on function public.create_apartment(text) from public, anon, authenticated;
grant execute on function public.create_apartment(text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
