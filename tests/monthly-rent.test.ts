import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { monthlyRentRows } from "../src/lib/rules";
import { MonthlyRent } from "../src/components/monthly-rent";
import { emptyData, type Data, type Payment } from "../src/lib/types";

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

describe("monthly resident rent lists", () => {
  it("uses the billed resident and rent month even after turnover or a late payment", () => {
    const rows = monthlyRentRows(data, month);
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.record.id === "r1")).toMatchObject({ resident: { full_name: "Former Resident" }, paid: 10000, due: 0, status: "Paid" });
    expect(rows.find((row) => row.record.id === "r2")).toMatchObject({ resident: { full_name: "Current Resident" }, paid: 0, due: 12000 });
    expect(monthlyRentRows(data, "2026-02-01")[0]).toMatchObject({ paid: 0, due: 12000 });
  });
  it("keeps partial payments due until the balance is fully settled", () => {
    const partial = { ...data, payments: [{ ...payment, amount: 4000 }] };
    expect(monthlyRentRows(partial, month).find((row) => row.record.id === "r1")).toMatchObject({ paid: 4000, due: 6000 });
    partial.payments.push({ ...payment, id: "p2", amount: 6000 });
    expect(monthlyRentRows(partial, month).find((row) => row.record.id === "r1")).toMatchObject({ paid: 10000, due: 0 });
  });
  it("moves a paid record back to due after a void or a payment correction", () => {
    expect(monthlyRentRows({ ...data, payments: [{ ...payment, voided_at: "2026-02-06", void_reason: "Mistake" }] }, month).find((row) => row.record.id === "r1")?.due).toBe(10000);
    expect(monthlyRentRows({ ...data, payments: [{ ...payment, amount: 7000 }] }, month).find((row) => row.record.id === "r1")?.due).toBe(3000);
  });
  it("includes historical inactive units, filters apartments, and excludes vacant-only units", () => {
    const withVacancy = { ...data, units: [{ ...data.units[0], active: false }, { ...data.units[0], id: "vacant-unit", flat_number: "102" }] };
    expect(monthlyRentRows(withVacancy, month, "a1")).toHaveLength(2);
    expect(monthlyRentRows(withVacancy, month, "another-apartment")).toEqual([]);
    expect(monthlyRentRows(data, "2025-12-01")).toEqual([]);
  });
  it("treats zero rent as settled and uses adjusted monthly rent rather than current unit rent", () => {
    const changed = { ...data, rent_records: [{ ...data.rent_records[0], amount_due: 0 }], payments: [] };
    expect(monthlyRentRows(changed, month)[0]).toMatchObject({ paid: 0, due: 0, status: "Paid" });
    changed.rent_records[0].amount_due = 15000;
    expect(monthlyRentRows(changed, month)[0].due).toBe(15000);
  });
  it("renders two accessible status tabs and the due resident with their apartment and unit type", () => {
    const html = renderToStaticMarkup(createElement(MonthlyRent, { data, month, apartmentId: "", loaded: true, syncStatus: "Synced", onPayment: () => {} }));
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain("Current Resident");
    expect(html).not.toContain("Former Resident");
    expect(html).toContain("Example Apartments");
    expect(html).toContain("2BHK");
    expect(html).toContain("Record payment");
  });
  it("does not claim zero balances before data loads", () => {
    const html = renderToStaticMarkup(createElement(MonthlyRent, { data: emptyData, month, apartmentId: "", loaded: false, syncStatus: "Loading records", onPayment: () => {} }));
    expect(html).toContain("Loading records");
    expect(html).not.toContain("All rent is settled");
    expect(html).not.toContain("₹");
  });
});
