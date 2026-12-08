begin;

create function public.edit_move_in_date(p_tenancy uuid,p_start date,p_expected_start date) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare target public.tenancies; preceding public.vacancies; vacancy_count integer;
begin
  perform public.require_member();
  if p_start is null or p_start<'2000-01-01' or p_start>public.today_ist() then
    raise exception 'Choose a move-in date from 2000 through today';
  end if;
  perform pg_advisory_xact_lock(170001);
  select * into target from public.tenancies where id=p_tenancy for update;
  if not found then raise exception 'Tenancy not found. Refresh your records.'; end if;
  if p_expected_start is distinct from target.start_date then
    raise exception 'Move-in date changed. Refresh and try again.';
  end if;
  if p_start=target.start_date then return; end if;
  if target.end_date is not null and p_start>target.end_date then
    raise exception 'Move-in date cannot be after the move-out date';
  end if;
  perform 1 from public.units where id=target.unit_id for update;
  if exists(select 1 from public.tenancies t where t.unit_id=target.unit_id and t.id<>target.id
    and t.start_date<coalesce(target.end_date,'infinity'::date)
    and coalesce(t.end_date,'infinity'::date)>p_start) then
    raise exception 'Move-in date overlaps another tenancy';
  end if;
  perform 1 from public.vacancies where unit_id=target.unit_id for update;
  select count(*) into vacancy_count from public.vacancies where unit_id=target.unit_id and end_date=target.start_date;
  if vacancy_count<>1 then raise exception 'Vacancy history is missing or ambiguous. Review this flat before changing the date.'; end if;
  select * into preceding from public.vacancies where unit_id=target.unit_id and end_date=target.start_date;

  -- Payment writes lock these same rent records, so none can arrive after this check.
  perform 1 from public.rent_records where tenancy_id=target.id and month<date_trunc('month',p_start)::date for update;
  if exists(select 1 from public.payments p join public.rent_records r on r.id=p.rent_record_id
    where r.tenancy_id=target.id and r.month<date_trunc('month',p_start)::date) then
    raise exception 'Earlier rent months contain payment history, including reversed payments. Their records cannot be removed by changing the move-in date.';
  end if;
  delete from public.rent_records where tenancy_id=target.id and month<date_trunc('month',p_start)::date;
  -- Backdated months use the original agreed rent; retained monthly snapshots stay intact.
  insert into public.rent_records(tenancy_id,unit_id,month,amount_due,due_date)
    select target.id,target.unit_id,m::date,target.rent_amount,m::date+(target.due_day-1)
    from generate_series(date_trunc('month',p_start),date_trunc('month',target.start_date)-interval '1 month',interval '1 month') m
    on conflict(tenancy_id,month) do nothing;
  update public.tenancies set start_date=p_start where id=target.id;
  update public.vacancies set start_date=least(preceding.start_date,p_start),end_date=p_start,
    days_vacant=p_start-least(preceding.start_date,p_start),
    estimated_loss=round(preceding.rent_at_start::numeric/30*(p_start-least(preceding.start_date,p_start)))
    where id=preceding.id;
end $$;

revoke all on function public.edit_move_in_date(uuid,date,date) from public,anon,authenticated;
grant execute on function public.edit_move_in_date(uuid,date,date) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
