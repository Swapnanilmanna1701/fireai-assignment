import type { Data, Payment, RentRecord, Unit } from "./types";
export function istToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function monthEnd(month: string): string {
  const d = new Date(`${month}T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return d.toISOString().slice(0, 10);
}
export const monthOf = (date: string) => `${date.slice(0, 7)}-01`;
export function daysBetween(start: string, end: string): number {
  return Math.max(
    0,
    Math.round(
      (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) /
        86400000,
    ),
  );
}
export const vacancyFlagged = (start: string, today: string) =>
  daysBetween(start, today) > 15;
export const estimatedLoss = (rent: number, days: number) =>
  Math.round((rent * days) / 30);
export function paidFor(recordId: string, payments: Payment[]) {
  return payments
    .filter((p) => p.rent_record_id === recordId && !p.voided_at)
    .reduce((sum, p) => sum + p.amount, 0);
}
export function recordStatus(
  record: RentRecord | undefined,
  paid: number,
  today = istToday(),
) {
  if (!record) return "Vacant" as const;
  if (paid >= record.amount_due) return "Paid" as const;
  return today > record.due_date ? ("Overdue" as const) : ("Pending" as const);
}
export function unitSummary(
  unit: Unit,
  month: string,
  data: Data,
  today = istToday(),
) {
  const records = data.rent_records.filter(
    (r) => r.unit_id === unit.id && r.month === month,
  );
  const expected = records.reduce((s, r) => s + r.amount_due, 0);
  const paid = records.reduce((s, r) => s + paidFor(r.id, data.payments), 0);
  const unpaid = records
    .filter((r) => paidFor(r.id, data.payments) < r.amount_due)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  const status = recordStatus(
    unpaid[0] ?? records[0],
    unpaid[0] ? paidFor(unpaid[0].id, data.payments) : paid,
    today,
  );
  const viewDate = month < monthOf(today) ? monthEnd(month) : today;
  const tenancy =
    data.tenancies.find(
      (t) => t.id === (unpaid[0] ?? records[records.length - 1])?.tenancy_id,
    ) ??
    data.tenancies.find(
      (t) =>
        t.unit_id === unit.id &&
        t.start_date <= viewDate &&
        (!t.end_date || t.end_date > viewDate),
    );
  const tenant = data.tenants.find((t) => t.id === tenancy?.tenant_id);
  const vacancy = data.vacancies.find(
    (v) =>
      v.unit_id === unit.id &&
      v.start_date <= viewDate &&
      (!v.end_date || v.end_date > viewDate),
  );
  return {
    unit,
    records,
    expected,
    paid,
    balance: expected - paid,
    status,
    tenant,
    tenancy,
    vacancy,
    daysLate: unpaid[0] ? daysBetween(unpaid[0].due_date, today) : 0,
    daysVacant: vacancy ? daysBetween(vacancy.start_date, viewDate) : 0,
    partPaid: paid > 0 && paid < expected,
  };
}
export function monthlyTotals(data: Data, month: string, apartmentId = "") {
  const units = data.units.filter(
    (u) => !apartmentId || u.apartment_id === apartmentId,
  );
  const ids = new Set(units.map((u) => u.id));
  const records = data.rent_records.filter(
    (r) => r.month === month && ids.has(r.unit_id),
  );
  const expected = records.reduce((s, r) => s + r.amount_due, 0);
  const collected = records.reduce(
    (s, r) => s + paidFor(r.id, data.payments),
    0,
  );
  return {
    month,
    expected,
    collected,
    due: expected - collected,
    rate: expected ? Math.round((collected / expected) * 100) : 0,
  };
}
export function monthlyRentRows(data: Data, month: string, apartmentId = "") {
  return data.rent_records
    .filter((record) => record.month === month)
    .map((record) => {
      const unit = data.units.find((item) => item.id === record.unit_id);
      const apartment = data.apartments.find((item) => item.id === unit?.apartment_id);
      // Use the billed tenancy, including former residents in a turnover month.
      const tenancy = data.tenancies.find((item) => item.id === record.tenancy_id);
      const resident = data.tenants.find((item) => item.id === tenancy?.tenant_id);
      const paid = paidFor(record.id, data.payments);
      return { record, unit, apartment, resident, paid, due: Math.max(0, record.amount_due - paid), status: recordStatus(record, paid) };
    })
    .filter((row) => !apartmentId || row.unit?.apartment_id === apartmentId)
    .sort((a, b) => (a.resident?.full_name ?? "").localeCompare(b.resident?.full_name ?? "")
      || (a.apartment?.name ?? "").localeCompare(b.apartment?.name ?? "")
      || (a.unit?.flat_number ?? "").localeCompare(b.unit?.flat_number ?? "", undefined, { numeric: true }));
}
export function history(data: Data, apartmentId = "") {
  const ids = new Set(
    data.units
      .filter((u) => !apartmentId || u.apartment_id === apartmentId)
      .map((u) => u.id),
  );
  return [
    ...new Set(
      data.rent_records.filter((r) => ids.has(r.unit_id)).map((r) => r.month),
    ),
  ]
    .sort()
    .map((m) => monthlyTotals(data, m, apartmentId));
}
export const rupees = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n);
export const monthLabel = (m: string) =>
  new Date(`${m}T12:00:00Z`).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
