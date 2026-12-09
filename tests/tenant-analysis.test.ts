import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TenantAnalysis } from "../src/components/tenant-analysis";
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


describe("clear tenant payment overview", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-02-10T06:00:00Z")); });
  afterEach(() => vi.useRealTimers());
  const render = (data = history(), loaded = true, stale = false) => renderToStaticMarkup(createElement(TenantAnalysis, {
    data, month: "2026-02-01", apartmentId: "", loaded, stale, onDetails: () => {},
  }));
  it("leads with the balance and keeps monthly bills collapsed", () => {
    const html = render();
    for (const text of ["Overdue total", "Tenants overdue", "Tenants to check", "Balance due", "₹22,291.02", "Follow up", "Monthly bills (2)", "Total bill", "Left to pay"]) expect(html).toContain(text);
    expect(html).not.toContain("Danger zone");
    expect(html).not.toContain("Show chart");
    expect(html).not.toContain(' open=""');
  });
  it("separates confirmed balances from missing bill details", () => {
    const data = history(); data.utility_bills.pop();
    const html = render(data);
    expect(html).toContain("Known balance due");
    expect(html).toContain("₹11,145.51");
    expect(html).not.toContain("₹22,291.02");
    expect(html).toContain("1 month needs bill details and is excluded from this balance");
    expect(html).toContain("Missing water bill");
    expect(html).toContain("Unconfirmed");
  });
  it("counts a tenant once in the summary while including balances from both flats", () => {
    const data = history();
    data.units.push({ ...data.units[0], id: "second-flat", flat_number: "002" });
    data.tenancies.push({ ...data.tenancies[0], id: "second-tenancy", unit_id: "second-flat" });
    data.rent_records.push(...data.rent_records.map((record) => ({ ...record, id: `${record.id}-second`, unit_id: "second-flat", tenancy_id: "second-tenancy" })));
    data.utility_bills.push(...data.utility_bills.map((bill) => ({ ...bill, id: `${bill.id}-second`, unit_id: "second-flat" })));
    const html = render(data);
    expect(html).toContain("₹44,582.04");
    expect(html).toContain("<dt>Tenants overdue</dt><dd>1</dd>");
  });
  it("does not present missing bills or failed loads as a zero balance", () => {
    const missing = history(); missing.utility_bills = [];
    expect(render(missing)).toContain("Needs checking");
    const failed = history(); failed.utility_bills_error = "Offline";
    const html = render(failed, true, true);
    expect(html).toContain("Unavailable");
    expect(html).toContain("Needs checking");
    expect(html).toContain("Showing the last loaded records");
    expect(html).not.toContain("₹22,291.02");
  });
  it("distinguishes paid, pending, no bills, empty data, and loading", () => {
    const data = history();
    for (const month of ["2026-01-01", "2026-02-01"]) pay(data, month);
    data.utility_bills.forEach((bill) => bill.paid_on = "2026-02-10");
    expect(render(data)).toContain('class="badge paid">Paid</span>');
    vi.setSystemTime(new Date("2026-02-05T06:00:00Z"));
    expect(render(history(["2026-02-01"]))).toContain("Payment pending");
    data.rent_records = [];
    expect(render(data)).toContain("No bills yet");
    expect(render(emptyData)).toContain("No tenant history yet");
    expect(render(data, false)).toContain("Waiting for tenant payment records");
  });
});
