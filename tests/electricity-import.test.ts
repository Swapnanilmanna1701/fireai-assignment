import { beforeEach, describe, expect, it, vi } from "vitest";
import { utilityCSVTemplates, saveUtilityImport, validateUtilityImport } from "../src/lib/utility-import";
import { flatMonthlyBill, shiftMonth } from "../src/lib/rules";
import { emptyData, type Data, type UtilityBill } from "../src/lib/types";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/supabase", () => ({ rpc }));
const electricityCSVTemplate = utilityCSVTemplates.electricity;
const month = "2025-11-01";
const data: Data = { ...emptyData,
  apartments: [{ id: "a", name: "Example Apartment" }, { id: "b", name: "Other Apartment" }],
  units: [
    { id: "u1", apartment_id: "a", flat_number: "001", unit_type: "2BHK", allotted_rent: 10000, active: true, next_rent: null, next_rent_month: null },
    { id: "u2", apartment_id: "a", flat_number: "302", unit_type: "3BHK", allotted_rent: 12000, active: true, next_rent: null, next_rent_month: null },
    { id: "u3", apartment_id: "b", flat_number: "001", unit_type: "1BHK", allotted_rent: 8000, active: false, next_rent: null, next_rent_month: null },
  ],
  rent_records: [{ id: "r", unit_id: "u1", tenancy_id: "te", month: "2025-12-01", amount_due: 10000, due_date: "2025-12-05" }],
};
const source = "Electricity bill(Nov)\r\n" + electricityCSVTemplate + "Example Apartment,001,123.45";
const existing: UtilityBill = { id: "e", unit_id: "u1", kind: "electricity", month, consumed_units: 100, unit_rate: 7.25, amount: 725, version: 3, paid_on: null, payment_mode: null, payment_note: "" };
const parse = (csv = source, bills: UtilityBill[] = [], selectedMonth = month, rate = "7.25") => validateUtilityImport(csv, data, bills, selectedMonth, "electricity", rate);
beforeEach(() => { vi.clearAllMocks(); rpc.mockResolvedValue("saved-bill-id"); });

describe("electricity CSV preview", () => {
  it("matches the supplied columns and November title, preserving flat numbers and decimal readings", () => {
    expect(electricityCSVTemplate).toBe("Apartment Name,Flat Number,Meter Readings\n");
    expect(parse()[0]).toMatchObject({ line: 3, row: { apartment: "Example Apartment", flat: "001", unitId: "u1", month,
      consumedUnits: 123.45, rate: 7.25, amount: 895.01, version: 0 } });
  });
  it("requires the title's month and year to match without guessing a year", () => {
    expect(() => parse(source, [], "2025-12-01")).toThrow("sheet title says Nov");
    expect(() => parse(source.replace("(Nov)", "(November 2024)"))).toThrow("confirm the year");
    expect(parse(source.replace("(Nov)", "(November 2025)"))[0].row).toBeDefined();
    expect(() => parse(source.replace("(Nov)", "(Invalid)"))).toThrow("title");
    expect(() => parse(source, [], "2999-11-01")).toThrow("Choose a month");
  });
  it("accepts a title-free export, reordered headers, BOM, and physical line numbers", () => {
    expect(parse("\uFEFFMeter Readings,Flat Number,Apartment Name\r\n\r\n102,001, example apartment ")[0])
      .toMatchObject({ line: 3, row: { consumedUnits: 102, flat: "001" } });
  });
  it("blocks every occurrence of a conflicting flat instead of picking a reading", () => {
    const rows = parse(electricityCSVTemplate + "Example Apartment,302,89\nexample apartment,302,134\nExample Apartment,001,12");
    expect(rows[0].error).toContain("Duplicate flat");
    expect(rows[1].error).toContain("Duplicate flat");
    expect(rows[2].row?.consumedUnits).toBe(12);
  });
  it.each(["", "-1", "1.001", "NaN", "1e3", "=12+3", "10000001"])("rejects invalid consumed units %j", (reading) => {
    expect(parse(electricityCSVTemplate + `Example Apartment,001,${reading}`)[0].error).toBeTruthy();
  });
  it("requires an explicit rate, bounds total amounts, and accepts zero consumption", () => {
    for (const rate of ["", "0", "-1", "10001"]) expect(parse(source, [], month, rate)[0].error).toBeTruthy();
    expect(parse(electricityCSVTemplate + "Example Apartment,001,10000000", [], month, "10000")[0].error).toContain("must not exceed");
    expect(parse(electricityCSVTemplate + "Example Apartment,001,0")[0].row?.amount).toBe(0);
  });
  it("rejects invalid headers, empty sheets, extra cells, and oversized row counts", () => {
    for (const csv of ["", electricityCSVTemplate, "Apartment Name,Flat Number,Other\nA,1,2", "Apartment Name,Flat Number,Flat Number\nA,1,2", electricityCSVTemplate + "Example Apartment,001,1\n".repeat(501)])
      expect(() => parse(csv)).toThrow();
    expect(parse(electricityCSVTemplate + "Example Apartment,001,1,extra")[0].error).toContain("Column count");
  });
  it("requires matching flats, never fills blank apartment names, and checks inactive flats", () => {
    expect(parse(electricityCSVTemplate + "Missing,001,1")[0].error).toContain("Flat not found");
    expect(parse(electricityCSVTemplate + ",001,1")[0].error).toContain("every row");
    expect(parse(electricityCSVTemplate + "Other Apartment,001,1")[0].error).toContain("inactive");
  });
  it("keeps month, apartment, utility kind, payment status and revision separate", () => {
    expect(parse(source, [existing])[0].row).toMatchObject({ version: 3, previousAmount: 725 });
    expect(parse(source, [{ ...existing, paid_on: "2025-11-10" }])[0].error).toContain("already paid");
    expect(parse(source, [{ ...existing, month: "2025-10-01" }, { ...existing, kind: "water" }])[0].row?.version).toBe(0);
    const bills = [{ ...existing, unit_id: "u3" }];
    const rows = parse(electricityCSVTemplate + "Example Apartment,001,100\nOther Apartment,001,200", bills);
    expect(rows.map((row) => row.row?.version)).toEqual([0, 3]);
  });
});

describe("saving electricity imports and rent synchronization", () => {
  it("uses the manual bill RPC with a version check and does not mark a bill paid", async () => {
    const row = parse(source, [existing])[0].row!;
    expect(await saveUtilityImport([row])).toEqual([{ line: 3, ok: true }]);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("save_utility_bill", { p_unit: "u1", p_kind: "electricity", p_month: month,
      p_version: 3, p_units: 123.45, p_rate: 7.25, p_amount: null });
  });
  it("reports stale/paid failures per line and preserves successful saves", async () => {
    rpc.mockRejectedValueOnce(new Error("This bill changed. Refresh and try again."));
    const rows = parse(electricityCSVTemplate + "Example Apartment,001,100\nExample Apartment,302,200").map((item) => item.row!);
    expect(await saveUtilityImport(rows)).toEqual([
      { line: 2, ok: false, error: "This bill changed. Refresh and try again." }, { line: 3, ok: true },
    ]);
    expect(rpc).toHaveBeenCalledTimes(2);
  });
  it("adds the imported charge once to base rent and water, and requires every component to be collected", () => {
    const row = parse()[0].row!;
    const electricity: UtilityBill = { ...existing, consumed_units: row.consumedUnits, unit_rate: row.rate, amount: row.amount };
    const water: UtilityBill = { ...existing, id: "w", kind: "water", amount: 250.5, consumed_units: null, unit_rate: null };
    const records = { ...data, utility_bills: [electricity, water] };
    expect(flatMonthlyBill("u1", shiftMonth(month, 1), records)).toMatchObject({ baseRent: 10000, electricityAmount: 895.01, waterAmount: 250.5, expected: 11145.51, due: 11145.51, complete: true });
    const rentPaid: Data = { ...records, payments: [{ id: "p", rent_record_id: "r", amount: 10000, paid_on: "2025-11-10", mode: "cash", reference: "", note: "", voided_at: null, void_reason: null, created_at: "2025-11-10" }] };
    expect(flatMonthlyBill("u1", shiftMonth(month, 1), rentPaid).due).toBe(1145.51);
    expect(flatMonthlyBill("u1", shiftMonth(month, 1), { ...rentPaid, utility_bills: [{ ...electricity, paid_on: "2025-11-10" }, water] }).due).toBe(250.5);
    expect(flatMonthlyBill("u1", shiftMonth(month, 1), { ...rentPaid, utility_bills: records.utility_bills.map((bill) => ({ ...bill, paid_on: "2025-11-10" })) }).due).toBe(0);
    expect(flatMonthlyBill("u1", shiftMonth(month, 1), { ...records, utility_bills: [electricity] }).complete).toBe(false);
  });
});
