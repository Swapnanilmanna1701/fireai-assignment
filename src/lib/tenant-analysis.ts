import type { Data } from "./types";
import { flatMonthlyBill, istToday, monthEnd, monthOf, paidFor, shiftMonth, totalBillDueDate } from "./rules";

export type TenantMonthStatus = "paid" | "overdue" | "pending" | "incomplete";
export type TenantPaymentMonth = {
  month: string; status: TenantMonthStatus; reason: string | null;
  expected: number | null; collected: number | null; due: number | null;
  rentDue: number; electricityDue: number | null; waterDue: number | null;
};

export function tenantPaymentAnalysis(data: Data, throughMonth = monthOf(istToday()), apartmentId = "", today = istToday()) {
  const lastMonth = throughMonth < monthOf(today) ? throughMonth : monthOf(today);
  const tenancies = new Map(data.tenancies.map((tenancy) => [tenancy.id, tenancy]));
  const groups = new Map<string, { tenant: Data["tenants"][number]; unit: Data["units"][number] }>();
  for (const tenancy of data.tenancies) {
    if (tenancy.start_date > monthEnd(lastMonth)) continue;
    const tenant = data.tenants.find((item) => item.id === tenancy.tenant_id);
    const unit = data.units.find((item) => item.id === tenancy.unit_id);
    if (tenant && unit && (!apartmentId || unit.apartment_id === apartmentId)) groups.set(`${tenant.id}:${unit.id}`, { tenant, unit });
  }
  return [...groups].map(([key, { tenant, unit }]) => {
    const ownRecords = data.rent_records.filter((record) => record.unit_id === unit.id && record.month <= lastMonth
      && tenancies.get(record.tenancy_id)?.tenant_id === tenant.id);
    const months: TenantPaymentMonth[] = [...new Set(ownRecords.map((record) => record.month))].sort().map((month) => {
      const bill = flatMonthlyBill(unit.id, month, data);
      const records = ownRecords.filter((record) => record.month === month);
      const rentDue = records.reduce((sum, record) => sum + Math.max(0, Math.round((record.amount_due - paidFor(record.id, data.payments)) * 100)), 0) / 100;
      const shared = bill.records.some((record) => tenancies.get(record.tenancy_id)?.tenant_id !== tenant.id);
      const reason = shared ? "Multiple or missing billed tenants: review utility allocation."
        : data.utility_bills_error ? "Utility records are unavailable."
          : !bill.complete ? `Missing ${!bill.electricity && !bill.water ? "electricity and water bills" : !bill.electricity ? "electricity bill" : "water bill"} for ${bill.utilityMonth.slice(0, 7)}.` : null;
      return {
        month, reason,
        status: reason ? "incomplete" : bill.due <= 0 ? "paid" : today > totalBillDueDate(month) ? "overdue" : "pending",
        expected: reason ? null : bill.expected, collected: reason ? null : bill.paid, due: reason ? null : bill.due,
        rentDue,
        electricityDue: shared || data.utility_bills_error || !bill.electricity ? null : bill.electricity.paid_on ? 0 : bill.electricityAmount,
        waterDue: shared || data.utility_bills_error || !bill.water ? null : bill.water.paid_on ? 0 : bill.waterAmount,
      };
    });
    let streak = 0, longestStreak = 0;
    let previous = "", dangerEnd = "";
    for (const entry of months) {
      streak = entry.status === "overdue" ? (previous && shiftMonth(previous, 1) === entry.month ? streak + 1 : 1) : 0;
      if (streak >= 2 && streak >= longestStreak) { longestStreak = streak; dangerEnd = entry.month; }
      previous = entry.month;
    }
    const overdue = months.filter((entry) => entry.status === "overdue");
    return {
      key, tenant, unit, apartment: data.apartments.find((item) => item.id === unit.apartment_id), months,
      danger: longestStreak >= 2, longestStreak, dangerEnd,
      dangerStart: dangerEnd ? shiftMonth(dangerEnd, 1 - longestStreak) : "",
      overdueCount: overdue.length,
      overdueDue: overdue.reduce((sum, entry) => sum + Math.round((entry.due ?? 0) * 100), 0) / 100,
      incompleteCount: months.filter((entry) => entry.status === "incomplete").length,
    };
  }).sort((a, b) => Number(b.danger) - Number(a.danger) || b.overdueDue - a.overdueDue
    || a.tenant.full_name.localeCompare(b.tenant.full_name) || a.unit.flat_number.localeCompare(b.unit.flat_number, undefined, { numeric: true }));
}
