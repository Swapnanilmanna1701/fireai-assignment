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
export function shiftMonth(month: string, offset: number) {
  const date = new Date(`${monthOf(month)}T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 10);
}
export const totalBillDueDate = (month: string) => `${month.slice(0, 7)}-05`;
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
  const bill = flatMonthlyBill(unit.id, month, data);
  const { expected, paid } = bill;
  const unpaid = records
    .filter((r) => paidFor(r.id, data.payments) < r.amount_due)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  const dueDate = totalBillDueDate(month);
  const status = bill.due > 0 && today > dueDate ? "Overdue" as const
    : !bill.hasCharges ? "Vacant" as const
      : bill.due > 0 || !bill.complete ? "Pending" as const : "Paid" as const;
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
    bill,
    expected,
    paid,
    balance: bill.due,
    status,
    tenant,
    tenancy,
    vacancy,
    daysLate: bill.due > 0 ? daysBetween(dueDate, today) : 0,
    daysVacant: vacancy ? daysBetween(vacancy.start_date, viewDate) : 0,
    partPaid: paid > 0 && paid < expected,
  };
}
export function unitOccupancy(unit: Unit, data: Data, today = istToday()) {
  const tenancy = data.tenancies.find((item) => item.unit_id === unit.id
    && item.start_date <= today && (!item.end_date || item.end_date > today));
  const resident = data.tenants.find((item) => item.id === tenancy?.tenant_id);
  return { occupied: !!tenancy, tenancy, resident };
}
export function monthlyTotals(data: Data, month: string, apartmentId = "") {
  const rows = monthlyBillRows(data, month, apartmentId);
  const sum = (key: "expected" | "paid" | "due" | "baseRent" | "electricityAmount" | "waterAmount") => rows.reduce((total, row) => total + Math.round(row[key] * 100), 0) / 100;
  const expected = sum("expected"), collected = sum("paid");
  return {
    month,
    expected,
    collected,
    due: sum("due"),
    baseRent: sum("baseRent"), electricity: sum("electricityAmount"), water: sum("waterAmount"),
    incomplete: rows.filter((row) => !row.complete).length,
    available: !data.utility_bills_error,
    rate: expected ? Math.round((collected / expected) * 100) : 0,
  };
}
export function flatMonthlyBill(unitId: string, month: string, data: Data) {
  const records = data.rent_records.filter((record) => record.unit_id === unitId && record.month === month);
  const utilityMonth = shiftMonth(month, -1);
  const utilities = (data.utility_bills ?? []).filter((bill) => bill.unit_id === unitId && bill.month === utilityMonth);
  const electricity = utilities.find((bill) => bill.kind === "electricity");
  const water = utilities.find((bill) => bill.kind === "water");
  const baseRent = records.reduce((sum, record) => sum + record.amount_due, 0);
  const rentPaid = records.reduce((sum, record) => sum + paidFor(record.id, data.payments), 0);
  const electricityPaise = Math.round((electricity?.amount ?? 0) * 100);
  const waterPaise = Math.round((water?.amount ?? 0) * 100);
  const expectedPaise = baseRent * 100 + electricityPaise + waterPaise;
  const paidPaise = rentPaid * 100 + (electricity?.paid_on ? electricityPaise : 0) + (water?.paid_on ? waterPaise : 0);
  return {
    records, electricity, water, baseRent, rentPaid, utilityMonth,
    electricityAmount: electricityPaise / 100, waterAmount: waterPaise / 100,
    expected: expectedPaise / 100, paid: paidPaise / 100, due: Math.max(0, expectedPaise - paidPaise) / 100,
    complete: !!electricity && !!water && !data.utility_bills_error,
    available: !data.utility_bills_error,
    hasCharges: records.length > 0 || utilities.length > 0,
  };
}
export function monthlyBillRows(data: Data, month: string, apartmentId = "") {
  return data.units.filter((unit) => !apartmentId || unit.apartment_id === apartmentId)
    .map((unit) => {
      const bill = flatMonthlyBill(unit.id, month, data);
      const residents = bill.records.map((record) => ({ record, resident: data.tenants.find((tenant) => tenant.id === data.tenancies.find((tenancy) => tenancy.id === record.tenancy_id)?.tenant_id) }));
      return { ...bill, unit, apartment: data.apartments.find((item) => item.id === unit.apartment_id), residents };
    }).filter((row) => row.hasCharges)
    .sort((a, b) => (a.apartment?.name ?? "").localeCompare(b.apartment?.name ?? "") || a.unit.flat_number.localeCompare(b.unit.flat_number, undefined, { numeric: true }));
}
export function history(data: Data, apartmentId = "") {
  const ids = new Set(
    data.units
      .filter((u) => !apartmentId || u.apartment_id === apartmentId)
      .map((u) => u.id),
  );
  return [
    ...new Set([
      ...data.rent_records.filter((r) => ids.has(r.unit_id)).map((r) => r.month),
      ...(data.utility_bills ?? []).filter((bill) => ids.has(bill.unit_id)).map((bill) => shiftMonth(bill.month, 1)),
    ]),
  ]
    .sort()
    .map((m) => monthlyTotals(data, m, apartmentId));
}
export const rupees = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(n);
export const monthLabel = (m: string) =>
  new Date(`${m}T12:00:00Z`).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
