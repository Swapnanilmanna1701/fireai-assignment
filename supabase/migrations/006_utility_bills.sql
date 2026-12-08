begin;

alter table public.settings add column electricity_rate numeric(8,2)
  check (electricity_rate > 0 and electricity_rate <= 10000);

create table public.utility_bills (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id),
  kind text not null check (kind in ('electricity','water')),
  month date not null check (extract(day from month)=1 and month >= '2000-01-01'),
  consumed_units numeric(12,2),
  unit_rate numeric(8,2),
  amount numeric(12,2) not null check (amount between 0 and 10000000),
  paid_on date,
  payment_mode text check (payment_mode in ('cash','upi','bank')),
  payment_note text not null default '' check (length(payment_note)<=1000),
  version integer not null default 1 check (version>0),
  unique(unit_id,kind,month),
  check ((kind='electricity' and consumed_units is not null and consumed_units between 0 and 10000000
      and unit_rate is not null and unit_rate>0 and unit_rate<=10000 and amount=round(consumed_units*unit_rate,2))
    or (kind='water' and consumed_units is null and unit_rate is null)),
  check ((paid_on is null)=(payment_mode is null)),
  check (paid_on is null or (paid_on >= '2000-01-01' and amount>0))
);
create index utility_bills_month on public.utility_bills(month);
alter table public.utility_bills enable row level security;
create policy member_read on public.utility_bills for select to authenticated using (public.is_member());
revoke all on public.utility_bills from public, anon, authenticated;
grant select on public.utility_bills to authenticated;
create trigger audit_row after insert or update or delete on public.utility_bills
  for each row execute function public.audit_change();

create function public.save_utility_bill(p_unit uuid, p_kind text, p_month date,
  p_units numeric, p_rate numeric, p_amount numeric, p_version integer default 0) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare existing public.utility_bills; total numeric; result uuid; is_active boolean;
begin
  perform public.require_member();
  if p_kind is null or p_kind not in ('electricity','water') then raise exception 'Choose electricity or water'; end if;
  if p_month is null or extract(day from p_month)<>1 or p_month<'2000-01-01' or p_month>date_trunc('month',public.today_ist())::date
    then raise exception 'Choose a month from 2000 through this month'; end if;
  if p_version is null or p_version<0 then raise exception 'Invalid bill version'; end if;
  if p_kind='electricity' then
    if p_units is null or p_units not between 0 and 10000000 or p_units<>trunc(p_units,2)
      then raise exception 'Enter consumed units with at most 2 decimal places'; end if;
    if p_rate is null or p_rate<=0 or p_rate>10000 or p_rate<>trunc(p_rate,2)
      then raise exception 'Enter a positive rate with at most 2 decimal places'; end if;
    total := round(p_units*p_rate,2);
  else
    if p_units is not null or p_rate is not null then raise exception 'Water bills use an amount, not meter units'; end if;
    total := p_amount;
  end if;
  if total is null or total not between 0 and 10000000 or total<>trunc(total,2)
    then raise exception 'Enter an amount from 0 to 10,000,000 with at most 2 decimal places'; end if;
  -- Serializes creation for this flat; the version check protects edits from stale browser tabs.
  select active into is_active from public.units where id=p_unit for update;
  if not found then raise exception 'Unit not found'; end if;
  select * into existing from public.utility_bills where unit_id=p_unit and kind=p_kind and month=p_month for update;
  if found then
    if existing.version<>p_version then raise exception 'This bill changed. Refresh and try again.'; end if;
    if existing.paid_on is not null then raise exception 'Reverse the recorded payment before changing a paid bill'; end if;
    update public.utility_bills set consumed_units=p_units, unit_rate=p_rate, amount=total, version=version+1
      where id=existing.id returning id into result;
  else
    if p_version<>0 then raise exception 'This bill changed. Refresh and try again.'; end if;
    if not is_active then raise exception 'Cannot create a bill for an inactive flat'; end if;
    insert into public.utility_bills(unit_id,kind,month,consumed_units,unit_rate,amount)
      values(p_unit,p_kind,p_month,p_units,p_rate,total) returning id into result;
  end if;
  return result;
end $$;

create function public.set_utility_payment(p_bill uuid, p_version integer, p_paid_on date, p_mode text, p_note text default '') returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare bill public.utility_bills;
begin
  perform public.require_member();
  select * into bill from public.utility_bills where id=p_bill for update;
  if not found then raise exception 'Bill not found'; end if;
  if p_version is null or bill.version<>p_version then raise exception 'This bill changed. Refresh and try again.'; end if;
  if p_note is null or length(p_note)>1000 then raise exception 'Use a payment note up to 1000 characters'; end if;
  if p_paid_on is null then
    if bill.paid_on is null then raise exception 'This bill has no payment to reverse'; end if;
    if p_note !~ '[^[:space:]]' then raise exception 'Enter a reason for reversing the payment'; end if;
    if p_mode is not null then raise exception 'A reversed payment must not have a payment mode'; end if;
  else
    if bill.paid_on is not null then raise exception 'This bill is already paid'; end if;
    if bill.amount<=0 then raise exception 'A zero-amount bill needs no payment'; end if;
    if p_paid_on<'2000-01-01' or p_paid_on>public.today_ist() then raise exception 'Payment date must be from 2000 through today'; end if;
    if p_mode is null or p_mode not in ('cash','upi','bank') then raise exception 'Choose cash, UPI, or bank'; end if;
  end if;
  update public.utility_bills set paid_on=p_paid_on,payment_mode=p_mode,payment_note=trim(p_note),version=version+1 where id=p_bill;
end $$;

create function public.save_electricity_rate(p_rate numeric) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare previous jsonb;
begin
  perform public.require_member();
  if p_rate is null or p_rate<=0 or p_rate>10000 or p_rate<>trunc(p_rate,2)
    then raise exception 'Enter a positive rate with at most 2 decimal places'; end if;
  select to_jsonb(s) into previous from public.settings s where id=1 for update;
  update public.settings set electricity_rate=p_rate where id=1;
  insert into public.audit_log(actor,table_name,action,before_data,after_data)
    values(auth.uid(),'settings','UPDATE',previous,(select to_jsonb(s) from public.settings s where id=1));
end $$;

create or replace function public.backup_data() returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  perform public.require_member();
  return jsonb_build_object(
    'apartments',coalesce((select jsonb_agg(to_jsonb(t)) from apartments t),'[]'::jsonb),
    'units',coalesce((select jsonb_agg(to_jsonb(t)) from units t),'[]'::jsonb),
    'tenants',coalesce((select jsonb_agg(to_jsonb(t)) from tenants t),'[]'::jsonb),
    'tenancies',coalesce((select jsonb_agg(to_jsonb(t)) from tenancies t),'[]'::jsonb),
    'vacancies',coalesce((select jsonb_agg(to_jsonb(t)) from vacancies t),'[]'::jsonb),
    'rent_records',coalesce((select jsonb_agg(to_jsonb(t)) from rent_records t),'[]'::jsonb),
    'payments',coalesce((select jsonb_agg(to_jsonb(t)) from payments t),'[]'::jsonb),
    'utility_bills',coalesce((select jsonb_agg(to_jsonb(t)) from utility_bills t),'[]'::jsonb),
    'settings',coalesce((select jsonb_agg(to_jsonb(t)) from settings t),'[]'::jsonb),
    'push_subscriptions',coalesce((select jsonb_agg(to_jsonb(t)) from push_subscriptions t),'[]'::jsonb),
    'notification_log',coalesce((select jsonb_agg(to_jsonb(t)) from notification_log t),'[]'::jsonb),
    'audit_log',coalesce((select jsonb_agg(to_jsonb(t)) from audit_log t),'[]'::jsonb));
end $$;

revoke all on function public.save_utility_bill(uuid,text,date,numeric,numeric,numeric,integer),
  public.set_utility_payment(uuid,integer,date,text,text),public.save_electricity_rate(numeric),public.backup_data()
  from public,anon,authenticated;
grant execute on function public.save_utility_bill(uuid,text,date,numeric,numeric,numeric,integer),
  public.set_utility_payment(uuid,integer,date,text,text),public.save_electricity_rate(numeric),public.backup_data()
  to authenticated,service_role;
notify pgrst,'reload schema';
commit;
