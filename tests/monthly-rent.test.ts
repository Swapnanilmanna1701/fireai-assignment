import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { flatMonthlyBill, monthlyBillRows, monthlyTotals, history, rupees, unitSummary, shiftMonth } from "../src/lib/rules";
import { MonthlyRent } from "../src/components/monthly-rent";
import { emptyData, type Data, type Payment, type UtilityBill } from "../src/lib/types";
import { reminderData } from "./fixtures/tenant-reminder";

const month = "2026-01-01";
const payment: Payment = { id: "p1", rent_record_id: "r1", amount: 10000, paid_on: "2026-02-05", mode: "upi", reference: "", note: "", voided_at: null, void_reason: null, created_at: "2026-02-05" };
const data: Data = {
  ...emptyData,
  apartments: [{ id: "a1", name: "Example Apartments" }],
  units: [{ id: "u1", apartment_id: "a1", flat_number: "101", unit_type: "2BHK", allotted_rent: 12000, next_rent: null, next_rent_month: null, active: true }],
  tenants: [{ id: "resident1", full_name: "Former Resident", phone: "9000000000", email: null }, { id: "resident2", full_name: "Current Resident", phone: "9000000001", email: null }],
  tenancies: [
    { id: "t1", unit_id: "u1", tenant_id: "resident1", start_date: month, end_date: "2026-01-15", rent_amount: 10000, deposit: 0, due_day: 5 },
    { id: "t2", unit_id: "u1", tenant_id: "resident2", start_date: "2026-01-15", end_date: null, rent_amount: 12000, deposit: 0, due_day: 5 },
  ],
  rent_records: [
    { id: "r1", tenancy_id: "t1", unit_id: "u1", month, amount_due: 10000, due_date: "2026-01-05" },
    { id: "r2", tenancy_id: "t2", unit_id: "u1", month, amount_due: 12000, due_date: "2026-01-05" },
    { id: "r3", tenancy_id: "t2", unit_id: "u1", month: "2026-02-01", amount_due: 12000, due_date: "2026-02-05" },
  ],
  payments: [payment],
};

const electric: UtilityBill = { id: "electric", unit_id: "u1", month: "2025-12-01", kind: "electricity", consumed_units: 123.45, unit_rate: 7.25, amount: 895.01, paid_on: null, payment_mode: null, payment_note: "", version: 1 };
const water: UtilityBill = { ...electric, id: "water", kind: "water", consumed_units: null, unit_rate: null, amount: 250.50 };
const combined: Data = { ...data, utility_bills: [electric, water] };
const render = (records: Data, loaded = true) => renderToStaticMarkup(createElement(MonthlyRent, { data: records, month, apartmentId: "", loaded, syncStatus: "Synced", onPayment: () => {}, onUtilityPayment: () => {}, onUtilities: () => {}, onRefresh: async () => {} }));

describe("combined monthly bills", () => {
  it("shows an email action for unpaid bills and removes it after full payment", () => {
    const bill = reminderData();
    expect(render(bill)).toContain("Send email alert");
    expect(render(bill)).not.toContain("disabled");
    bill.payments = [{ ...payment, rent_record_id: "r", amount: 10000 }];
    expect(render(bill)).toContain("Send email alert");
    bill.utility_bills.forEach((item) => item.paid_on = "2026-01-20");
    expect(render(bill)).not.toContain("Send email alert");
    bill.payments[0].voided_at = "2026-01-21";
    expect(render(bill)).toContain("Send email alert");
  });
  it("explains disabled email actions for missing utilities, missing contacts, and ambiguous tenants", () => {
    const bill = reminderData();
    bill.tenants[0].email = null;
    expect(render(bill)).toContain("Add an email address");
    expect(render(bill)).toContain("disabled");
    bill.utility_bills.pop();
    expect(render(bill)).toContain("Complete electricity and water bills");
    expect(render(combined)).toContain("billed recipient is ambiguous");
  });
  it("uses December base rent and November utilities, excluding November rent and December utilities", () => {
    const december: Data = { ...data, rent_records: [
      { ...data.rent_records[0], month: "2026-12-01", amount_due: 13000 },
      { ...data.rent_records[0], id: "old", month: "2026-11-01", amount_due: 9000 },
    ], payments: [], utility_bills: [
      { ...electric, month: "2026-11-01", amount: 800 }, { ...water, month: "2026-11-01", amount: 200 },
      { ...electric, id: "dec-electric", month: "2026-12-01", amount: 4000 }, { ...water, id: "dec-water", month: "2026-12-01", amount: 1000 },
    ] };
    expect(flatMonthlyBill("u1", "2026-12-01", december)).toMatchObject({ baseRent: 13000, utilityMonth: "2026-11-01", electricityAmount: 800, waterAmount: 200, expected: 14000 });
    expect(flatMonthlyBill("u1", "2027-01-01", december)).toMatchObject({ baseRent: 0, electricityAmount: 4000, waterAmount: 1000, expected: 5000 });
    expect(shiftMonth("2026-01-01", -1)).toBe("2025-12-01");
    expect(history(december).find((row) => row.month === "2026-12-01")?.expected).toBe(14000);
  });
  it("charges full stored monthly rent for a mid-month move-in without daily proration", () => {
    const movedIn: Data = { ...combined, tenancies: [data.tenancies[1]], rent_records: [data.rent_records[1]], payments: [] };
    expect(flatMonthlyBill("u1", month, movedIn)).toMatchObject({ baseRent: 12000, expected: 13145.51 });
  });
  it("marks previous-month utility balances overdue even after this month's base rent is paid", () => {
    const rentPaid = { ...combined, rent_records: [data.rent_records[0]] };
    expect(unitSummary(data.units[0], month, rentPaid, "2026-01-06")).toMatchObject({ status: "Overdue", daysLate: 1, balance: 1145.51 });
  });
  it("counts utilities once per flat even when two tenants have rent in the same month", () => {
    const rows = monthlyBillRows(combined, month);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ baseRent: 22000, electricityAmount: 895.01, waterAmount: 250.50, expected: 23145.51, paid: 10000, due: 13145.51, complete: true });
    expect(rows[0].residents.map((item) => item.resident?.full_name)).toEqual(["Former Resident", "Current Resident"]);
  });
  it("keeps billing months and apartments separate, including identical flat numbers", () => {
    const other: Data = { ...combined, apartments: [...data.apartments, { id: "a2", name: "Other property" }], units: [...data.units, { ...data.units[0], id: "u2", apartment_id: "a2" }], utility_bills: [...combined.utility_bills, { ...electric, id: "other", unit_id: "u2", amount: 500 }] };
    expect(monthlyBillRows(other, month, "a1")).toHaveLength(1);
    expect(monthlyBillRows(other, month, "a2")[0].expected).toBe(500);
    expect(monthlyBillRows(other, "2026-02-01")[0]).toMatchObject({ baseRent: 12000, expected: 12000, electricity: undefined, water: undefined, complete: false });
  });
  it("deducts partial rent and utility payments independently without charging them twice", () => {
    const paidWater = { ...combined, utility_bills: [electric, { ...water, paid_on: "2026-02-07", payment_mode: "cash" as const }], payments: [{ ...payment, amount: 4000 }] };
    expect(flatMonthlyBill("u1", month, paidWater)).toMatchObject({ expected: 23145.51, paid: 4250.5, due: 18895.01 });
    expect(monthlyTotals(paidWater, month)).toMatchObject({ expected: 23145.51, collected: 4250.5, due: 18895.01 });
  });
  it("moves a fully paid bill back to due after a utility reversal or rent-payment void", () => {
    const settled: Data = { ...combined, payments: [payment, { ...payment, id: "p2", rent_record_id: "r2", amount: 12000 }], utility_bills: [electric, water].map((bill) => ({ ...bill, paid_on: "2026-02-07", payment_mode: "upi" })) };
    expect(flatMonthlyBill("u1", month, settled).due).toBe(0);
    expect(render(settled)).toContain('aria-label="Paid 1"');
    expect(flatMonthlyBill("u1", month, { ...settled, utility_bills: [electric, settled.utility_bills[1]] }).due).toBe(895.01);
    expect(flatMonthlyBill("u1", month, { ...settled, payments: [{ ...payment, voided_at: "2026-02-07" }, settled.payments[1]] }).due).toBe(10000);
  });
  it("never treats a missing bill as a final zero charge, but accepts explicit zero bills", () => {
    const rentPaid: Data = { ...data, rent_records: [data.rent_records[0]], payments: [payment] };
    expect(flatMonthlyBill("u1", month, rentPaid)).toMatchObject({ expected: 10000, due: 0, complete: false });
    expect(render(rentPaid)).toContain('aria-label="Paid 0"');
    expect(render(rentPaid)).toContain("Not entered");
    const zeroBills = { ...rentPaid, utility_bills: [{ ...electric, consumed_units: 0, amount: 0 }, { ...water, amount: 0 }] };
    expect(flatMonthlyBill("u1", month, zeroBills).complete).toBe(true);
    expect(render(zeroBills)).toContain('aria-label="Paid 1"');
  });
  it("includes utility-only and historical inactive flats in monthly totals and history", () => {
    const vacant: Data = { ...emptyData, apartments: data.apartments, units: [{ ...data.units[0], active: false }], utility_bills: [electric, water] };
    expect(monthlyBillRows(vacant, month)[0]).toMatchObject({ baseRent: 0, expected: 1145.51, due: 1145.51 });
    expect(history(vacant)).toHaveLength(1);
    expect(history(vacant)[0].month).toBe("2026-01-01");
    expect(history(vacant)[0].expected).toBe(1145.51);
    expect(history(vacant, "other")).toEqual([]);
  });
  it("uses stored monthly rent and bills, never current default rates or unit rent", () => {
    expect(flatMonthlyBill("u1", month, { ...combined, units: [{ ...data.units[0], allotted_rent: 99999 }] }).expected).toBe(23145.51);
    const adjusted = { ...combined, utility_bills: [{ ...electric, amount: 1000.55 }, water] };
    expect(monthlyTotals(adjusted, month).expected).toBe(23251.05);
    expect(unitSummary(data.units[0], month, adjusted).balance).toBe(13251.05);
    expect(rupees(23251.05)).toBe("₹23,251.05");
  });
  it("shows one flat with the complete bill breakdown and separate payment actions", () => {
    const html = render(combined);
    for (const text of ["Base rent", "Electricity", "Water", "Final monthly bill", "₹23,145.51", "₹13,145.51", "Former Resident", "Current Resident", "Flat 101", "Record rent payment", "Record electricity payment", "Record water payment"]) expect(html).toContain(text);
    expect(html).toContain("Base rent · January 2026");
    expect(html).toContain("Electricity · December 2025");
    expect(html).toContain("Water · December 2025");
    expect(html).toContain("2026-01-05");
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html.match(/class="rent-row"/g)).toHaveLength(1);
  });
  it("does not report full totals when utility data is unavailable or records have not loaded", () => {
    const unavailable = { ...combined, utility_bills_error: "Utility setup missing" };
    expect(monthlyTotals(unavailable, month).available).toBe(false);
    expect(flatMonthlyBill("u1", month, unavailable).complete).toBe(false);
    expect(render(unavailable)).toContain("Combined totals are unavailable");
    expect(render(unavailable)).not.toContain("₹23,145.51");
    expect(render(emptyData, false)).not.toContain("₹");
  });
});
