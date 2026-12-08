import type { Data, Tenancy } from "./types";
import { monthOf } from "./rules";
import { pastDate } from "./validation";

export function moveInDatePreview(tenancy: Tenancy, date: string, data: Data) {
  const parsed = pastDate.safeParse(date);
  if (!parsed.success) return { error: parsed.error.issues[0].message, addedMonths: 0, removedMonths: 0 };
  if (tenancy.end_date && date > tenancy.end_date)
    return { error: "Move-in date cannot be after the move-out date.", addedMonths: 0, removedMonths: 0 };
  if (data.tenancies.some((other) => other.unit_id === tenancy.unit_id && other.id !== tenancy.id
    && (!tenancy.end_date || other.start_date < tenancy.end_date) && (!other.end_date || other.end_date > date)))
    return { error: "Move-in date overlaps another tenancy.", addedMonths: 0, removedMonths: 0 };
  const removed = data.rent_records.filter((record) => record.tenancy_id === tenancy.id && record.month < monthOf(date));
  if (data.payments.some((payment) => removed.some((record) => record.id === payment.rent_record_id)))
    return { error: "Earlier rent months contain payment history, including reversed payments. Choose a date that keeps those months.", addedMonths: 0, removedMonths: removed.length };
  let addedMonths = 0;
  const cursor = new Date(`${monthOf(date)}T12:00:00Z`);
  while (cursor.toISOString().slice(0, 10) < monthOf(tenancy.start_date)) {
    const month = cursor.toISOString().slice(0, 10);
    if (!data.rent_records.some((record) => record.tenancy_id === tenancy.id && record.month === month)) addedMonths++;
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return { error: "", addedMonths, removedMonths: removed.length };
}
