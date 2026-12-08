import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { UtilityTable } from "../src/components/utility-bills";
import { decimalValue, electricityAmount, electricityRateSchema, utilityBillSchema, utilityMonthSchema, utilityRows } from "../src/lib/utilities";
import { emptyData, type Data, type UtilityBill } from "../src/lib/types";

const month = "2025-01-01";
const data: Data = { ...emptyData, apartments: [{ id: "a", name: "First apartment" }, { id: "b", name: "Second apartment" }], units: [
  { id: "u1", apartment_id: "a", flat_number: "101", unit_type: "2BHK", allotted_rent: 10000, next_rent: null, next_rent_month: null, active: true },
  { id: "u2", apartment_id: "a", flat_number: "102", unit_type: "2BHK", allotted_rent: 10000, next_rent: null, next_rent_month: null, active: true },
  { id: "u3", apartment_id: "b", flat_number: "201", unit_type: "1BHK", allotted_rent: 10000, next_rent: null, next_rent_month: null, active: false },
] };
const electric: UtilityBill = { id: "e", unit_id: "u1", month, kind: "electricity", consumed_units: 123.45, unit_rate: 7.25, amount: 895.01, paid_on: null, payment_mode: null, payment_note: "", version: 1 };
const water: UtilityBill = { ...electric, id: "w", kind: "water", consumed_units: null, unit_rate: null, amount: 250.50, paid_on: "2025-01-10", payment_mode: "cash" };

describe("utility amounts and validation", () => {
  it("calculates consumed kWh at the supplied rate, rounded half-up to paise", () => {
    expect(electricityAmount(123.45, 7.25)).toBe(895.01);
    expect(electricityAmount(0.15, 0.1)).toBe(0.02);
    expect(electricityAmount(1, 1.01)).toBe(1.01);
    expect(electricityAmount(0, 7.25)).toBe(0);
    expect(electricityAmount(10000000, 0.01)).toBe(100000);
  });
  it("does not assume a rate or treat blank readings as zero", () => {
    for (const value of ["", " ", "-1", "NaN", "Infinity", "1e3", "1.001", "10000001"])
      expect(decimalValue.safeParse(value).success).toBe(false);
    for (const value of ["", "0", "10000.01"])
      expect(electricityRateSchema.safeParse(value).success).toBe(false);
    expect(decimalValue.parse("0.00")).toBe(0);
    expect(electricityRateSchema.parse("7.25")).toBe(7.25);
  });
  it("validates utility type, decimal precision, calendar month and maximum total", () => {
    expect(utilityBillSchema.safeParse({ kind: "water", month, amount: "250.50" }).success).toBe(true);
    expect(utilityBillSchema.safeParse({ kind: "electricity", month, consumed_units: "123.45", unit_rate: "7.25" }).success).toBe(true);
    expect(utilityBillSchema.safeParse({ kind: "electricity", month, consumed_units: "10000000", unit_rate: "10000" }).success).toBe(false);
    for (const value of ["2025-01-02", "2025-02-30", "1999-01-01", "2999-01-01", ""])
      expect(utilityMonthSchema.safeParse(value).success).toBe(false);
  });
});
describe("monthly utility table", () => {
  it("keeps flats, utility types, months and apartments separate", () => {
    const bills = [electric, water, { ...electric, id: "feb", month: "2025-02-01", amount: 500 }];
    expect(utilityRows(data, bills, month, "electricity", "a").map((row) => row.bill?.id)).toEqual(["e", undefined]);
    expect(utilityRows(data, bills, month, "water", "a")[0].bill?.id).toBe("w");
    expect(utilityRows(data, bills, "2025-02-01", "electricity", "a")[0].bill?.id).toBe("feb");
    expect(utilityRows(data, bills, month, "electricity", "b")).toHaveLength(0);
  });
  it("retains historical bills for inactive flats without creating new bills for them", () => {
    expect(utilityRows(data, [{ ...electric, unit_id: "u3" }], month, "electricity", "b")).toHaveLength(1);
    expect(utilityRows(data, [], month, "electricity", "b")).toHaveLength(0);
  });
  it("shows consumed units, rate, amount and unpaid state without inventing missing readings", () => {
    const html = renderToStaticMarkup(createElement(UtilityTable, { data, bills: [electric], month, kind: "electricity", apartmentId: "a", disabled: false, onAction: () => {} }));
    for (const text of ["First apartment", "101", "102", "consumed units (kWh)", "123.45", "₹7.25", "₹895.01", "Not entered", "Record payment", "Edit bill", "Add bill"])
      expect(html).toContain(text);
    expect(html).not.toContain("Reverse payment");
  });
  it("shows water amounts and paid state with no electricity columns", () => {
    const html = renderToStaticMarkup(createElement(UtilityTable, { data, bills: [electric, water], month, kind: "water", apartmentId: "a", disabled: false, onAction: () => {} }));
    expect(html).toContain("Water bill"); expect(html).toContain("₹250.50");
    expect(html).toContain("2025-01-10 · CASH"); expect(html).toContain("Reverse payment");
    expect(html).not.toContain("consumed units"); expect(html).not.toContain("₹895.01");
  });
  it("treats zero consumption as no charge and disables saving when data is stale", () => {
    const html = renderToStaticMarkup(createElement(UtilityTable, { data, bills: [{ ...electric, consumed_units: 0, amount: 0 }], month, kind: "electricity", apartmentId: "a", disabled: true, onAction: () => {} }));
    expect(html).toContain("No charge"); expect(html).not.toContain("Record payment");
    expect(html).toContain('disabled=""');
  });
});
