import { describe, expect, it } from "vitest";
import { tenantPaymentAnalysis } from "../src/lib/tenant-analysis";
import { shiftMonth } from "../src/lib/rules";
import type { Data, Payment } from "../src/lib/types";
import { emptyData } from "../src/lib/types";
import { reminderData } from "./fixtures/tenant-reminder";

function history(months = ["2026-01-01", "2026-02-01"]): Data {
  const data = reminderData();
  const rent = data.rent_records[0];
  const bills = data.utility_bills;
  data.rent_records = months.map((month, i) => ({ ...rent, id: `r${i}`, month, due_date: month.slice(0, 7) + "-05" }));
  data.utility_bills = months.flatMap((month, i) => bills.map((bill) => ({ ...bill, id: `${bill.kind}${i}`, month: shiftMonth(month, -1) })));
  return data;
}
const analyse = (data = history(), today = "2026-02-10", month = "2026-02-01", apartment = "") => tenantPaymentAnalysis(data, month, apartment, today);
function pay(data: Data, month: string, amount = 10000) {
  const record = data.rent_records.find((record) => record.month === month)!;
  const payment: Payment = { id: `payment-${month}`, rent_record_id: record.id, amount, paid_on: "2026-02-10", mode: "bank", reference: "", note: "", voided_at: null, void_reason: null, created_at: "2026-02-10T00:00:00Z" };
  data.payments.push(payment);
  return payment;
}

describe("tenant payment analysis", () => {
  it("flags two consecutive overdue combined bills with exact rent and prior-month utilities", () => {
    const row = analyse()[0];
    expect(row).toMatchObject({ danger: true, longestStreak: 2, dangerStart: "2026-01-01", dangerEnd: "2026-02-01", overdueDue: 22291.02 });
    expect(row.months[0]).toMatchObject({ status: "overdue", expected: 11145.51, collected: 0, due: 11145.51, rentDue: 10000, electricityDue: 895.01, waterDue: 250.5 });
  });
  it("does not count the current billing month as overdue until after the fifth", () => {
    expect(analyse(history(), "2026-02-05")[0]).toMatchObject({ danger: false, overdueCount: 1 });
    expect(analyse(history(), "2026-02-05")[0].months[1].status).toBe("pending");
    expect(analyse(history(), "2026-02-06")[0].danger).toBe(true);
  });
  it("counts a partial balance, including utility-only arrears", () => {
    const data = history();
    pay(data, "2026-01-01"); pay(data, "2026-02-01");
    expect(analyse(data)[0]).toMatchObject({ danger: true, overdueDue: 2291.02 });
    expect(analyse(data)[0].months[0]).toMatchObject({ rentDue: 0, due: 1145.51 });
  });
  it("clears the flag after settling one month and restores it when a payment is reversed", () => {
    const data = history();
    const payment = pay(data, "2026-01-01");
    data.utility_bills.filter((bill) => bill.month === "2025-12-01").forEach((bill) => bill.paid_on = "2026-02-10");
    expect(analyse(data)[0].danger).toBe(false);
    expect(analyse(data)[0].months[0]).toMatchObject({ status: "paid", due: 0, collected: 11145.51 });
    payment.voided_at = "2026-02-11T00:00:00Z";
    expect(analyse(data)[0]).toMatchObject({ danger: true, overdueDue: 21145.51 });
  });
  it("does not join nonconsecutive months or a gap with no rent record", () => {
    expect(analyse(history(["2025-12-01", "2026-02-01"]))[0]).toMatchObject({ danger: false, overdueCount: 2 });
  });
  it("handles the year boundary and finds the longest remaining overdue run", () => {
    expect(analyse(history(["2025-11-01", "2025-12-01", "2026-01-01"]))[0]).toMatchObject({ danger: true, longestStreak: 3, dangerStart: "2025-11-01", dangerEnd: "2026-01-01" });
  });
  it("keeps an older unpaid pair flagged even when a later month is paid", () => {
    const data = history(["2025-12-01", "2026-01-01", "2026-02-01"]);
    pay(data, "2026-02-01");
    data.utility_bills.filter((bill) => bill.month === "2026-01-01").forEach((bill) => bill.paid_on = "2026-02-10");
    expect(analyse(data)[0]).toMatchObject({ danger: true, dangerStart: "2025-12-01", dangerEnd: "2026-01-01" });
  });
  it("requires both saved utility bills, accepting explicit zero charges", () => {
    const data = history(); data.utility_bills.pop();
    expect(analyse(data)[0]).toMatchObject({ danger: false, incompleteCount: 1 });
    expect(analyse(data)[0].months[1]).toMatchObject({ status: "incomplete", expected: null, due: null, rentDue: 10000, waterDue: null });
    expect(analyse(data)[0].months[1].reason).toContain("Missing water bill for 2026-01");
    const zero = history(); zero.utility_bills.forEach((bill) => bill.amount = 0);
    expect(analyse(zero)[0]).toMatchObject({ danger: true, overdueDue: 20000 });
  });
  it("does not report combined totals or confirmed danger flags when utilities fail to load", () => {
    const data = history(); data.utility_bills_error = "Connection failed";
    const row = analyse(data)[0];
    expect(row).toMatchObject({ danger: false, incompleteCount: 2 });
    expect(row.months.every((month) => month.due === null && month.electricityDue === null)).toBe(true);
  });
  it("keeps former and new tenants separate instead of transferring the previous tenant's debt", () => {
    const data = history(); data.tenancies[0].end_date = "2026-02-01";
    data.tenants.push({ ...data.tenants[0], id: "new", full_name: "New resident" });
    data.tenancies.push({ ...data.tenancies[0], id: "new-tenancy", tenant_id: "new", start_date: "2026-02-01", end_date: null });
    data.rent_records[1].tenancy_id = "new-tenancy";
    const rows = analyse(data);
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => !row.danger && row.overdueCount === 1)).toBe(true);
  });
  it("marks turnover months for review without double-counting a flat's utilities", () => {
    const data = history();
    data.tenants.push({ ...data.tenants[0], id: "other" });
    data.tenancies.push({ ...data.tenancies[0], id: "other-tenancy", tenant_id: "other" });
    data.rent_records.push({ ...data.rent_records[1], id: "other-rent", tenancy_id: "other-tenancy" });
    const rows = analyse(data);
    expect(rows.every((row) => !row.danger)).toBe(true);
    for (const row of rows) expect(row.months.find((month) => month.month === "2026-02-01")).toMatchObject({ status: "incomplete", rentDue: 10000, electricityDue: null, waterDue: null, due: null });
  });
  it("retains former tenants and inactive flat history, and supports apartment and month filters", () => {
    const data = history(); data.units[0].active = false; data.tenancies[0].end_date = "2026-02-02";
    expect(analyse(data)[0].danger).toBe(true);
    expect(analyse(data, "2026-02-10", "2026-01-01")[0]).toMatchObject({ danger: false, overdueCount: 1 });
    expect(analyse(data, "2026-02-10", "2026-02-01", "different")).toEqual([]);
  });
  it("includes tenants with no bills without inventing a payment record", () => {
    const data = history(); data.rent_records = [];
    expect(analyse(data)[0]).toMatchObject({ months: [], danger: false, incompleteCount: 0 });
    expect(analyse(emptyData)).toEqual([]);
  });
  it("does not flag future bills even when the dashboard month is ahead of today", () => {
    const data = history(["2026-02-01", "2026-03-01"]);
    expect(analyse(data, "2026-02-10", "2026-03-01")[0]).toMatchObject({ danger: false, overdueCount: 1 });
  });
});
