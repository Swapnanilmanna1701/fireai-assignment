import { beforeEach, describe, expect, it, vi } from "vitest";
import { utilityCSVTemplates, saveUtilityImport, validateUtilityImport } from "../src/lib/utility-import";
import { flatMonthlyBill, shiftMonth } from "../src/lib/rules";
import { emptyData, type Data, type UtilityBill } from "../src/lib/types";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/supabase", () => ({ rpc }));
const month = "2025-12-01";
const header = utilityCSVTemplates.water;
const data: Data = { ...emptyData,
  apartments: [{ id: "a", name: "First Building" }, { id: "b", name: "Second Building" }],
  units: [
    { id: "u1", apartment_id: "a", flat_number: "001", unit_type: "2BHK", allotted_rent: 10000, active: true, next_rent: null, next_rent_month: null },
    { id: "u2", apartment_id: "b", flat_number: "001", unit_type: "2BHK", allotted_rent: 8000, active: true, next_rent: null, next_rent_month: null },
  ],
  rent_records: [{ id: "r", unit_id: "u1", tenancy_id: "te", month: "2026-01-01", amount_due: 10000, due_date: "2026-01-05" }],
};
const existing: UtilityBill = { id: "w", unit_id: "u1", kind: "water", month, consumed_units: null, unit_rate: null, amount: 200, version: 3, paid_on: null, payment_mode: null, payment_note: "" };
const parse = (csv = header + "First Building,001,346", bills: UtilityBill[] = [], records = data, selectedMonth = month) => validateUtilityImport(csv, records, bills, selectedMonth, "water");
beforeEach(() => { vi.clearAllMocks(); rpc.mockResolvedValue("saved-bill-id"); });

describe("water CSV import", () => {
  it("accepts the supplied headers and matches apartment plus unit without requiring an electricity rate", () => {
    expect(header).toBe("Apartment Name,Unit Number,Water Bill(Rs)\n");
    const rows = parse(header + "First Building,001,346\nSecond Building,001,0");
    expect(rows[0]).toMatchObject({ line: 2, row: { kind: "water", unitId: "u1", flat: "001", month, amount: 346, consumedUnits: null, rate: null, version: 0 } });
    expect(rows[1].row).toMatchObject({ unitId: "u2", amount: 0 });
    expect(parse('\uFEFFWater Bill(Rs),Unit Number,Apartment Name\r\n\r\n250.50,001," first building "')[0]).toMatchObject({ line: 3, row: { unitId: "u1", amount: 250.5 } });
  });
  it.each(["", "-1", "1.001", "NaN", "Infinity", "1e3", "=12+3", "10000001"])("rejects invalid rupee amounts %j", (amount) => {
    expect(parse(header + `First Building,001,${amount}`)[0].error).toBeTruthy();
  });
  it("rejects malformed files and invalid months", () => {
    for (const csv of ["", header, "Apartment Name,Unit Number,Amount\nFirst Building,001,1", "Apartment Name,Unit Number,Unit Number\nFirst Building,001,1", header + "First Building,001,1\n".repeat(501)]) expect(() => parse(csv)).toThrow();
    expect(parse(header + "First Building,001,1,extra")[0].error).toContain("Column count");
    expect(() => parse(undefined, [], data, "2999-12-01")).toThrow("Choose a month");
    expect(() => parse(undefined, [], data, "2025-12-10")).toThrow("Choose a month");
  });
  it("rejects all duplicate rows and unknown flats while preserving other valid rows", () => {
    const rows = parse(header + "First Building,001,1\nfirst building,001,2\nSecond Building,001,3\nMissing,001,4\n,001,5");
    expect(rows[0].error).toContain("Duplicate flat");
    expect(rows[1].error).toContain("Duplicate flat");
    expect(rows[2].row?.unitId).toBe("u2");
    expect(rows[3].error).toContain("Flat not found");
    expect(rows[4].error).toContain("every row");
  });
  it("blocks paid bills and new inactive-flat bills, retaining revision checks for unpaid updates", () => {
    expect(parse(undefined, [existing])[0].row).toMatchObject({ version: 3, previousAmount: 200 });
    expect(parse(undefined, [{ ...existing, paid_on: "2025-12-10" }])[0].error).toContain("already paid");
    expect(parse(undefined, [{ ...existing, kind: "electricity" }, { ...existing, month: "2025-11-01" }])[0].row?.version).toBe(0);
    const inactive = { ...data, units: data.units.map((unit) => ({ ...unit, active: false })) };
    expect(parse(undefined, [], inactive)[0].error).toContain("inactive");
    expect(parse(undefined, [existing], inactive)[0].row?.version).toBe(3);
  });
  it("saves water amounts using the existing versioned RPC and reports per-row failures", async () => {
    const rows = parse(header + "First Building,001,346\nSecond Building,001,250.50", [existing]).map((item) => item.row!);
    rpc.mockRejectedValueOnce(new Error("This bill changed. Refresh and try again."));
    expect(await saveUtilityImport(rows)).toEqual([{ line: 2, ok: false, error: "This bill changed. Refresh and try again." }, { line: 3, ok: true }]);
    expect(rpc).toHaveBeenNthCalledWith(1, "save_utility_bill", { p_unit: "u1", p_kind: "water", p_month: month, p_version: 3, p_units: null, p_rate: null, p_amount: 346 });
    expect(rpc).toHaveBeenNthCalledWith(2, "save_utility_bill", { p_unit: "u2", p_kind: "water", p_month: month, p_version: 0, p_units: null, p_rate: null, p_amount: 250.5 });
  });
  it("synchronizes imported water into the following month's rent, including year rollover", () => {
    const water = { ...existing, amount: parse()[0].row!.amount };
    const electricity: UtilityBill = { ...existing, id: "e", kind: "electricity", consumed_units: 100, unit_rate: 7.25, amount: 725 };
    const records = { ...data, utility_bills: [electricity, water] };
    expect(flatMonthlyBill("u1", shiftMonth(month, 1), records)).toMatchObject({ waterAmount: 346, expected: 11071, due: 11071, complete: true });
    expect(flatMonthlyBill("u1", month, records).waterAmount).toBe(0);
    expect(flatMonthlyBill("u1", shiftMonth(month, 1), { ...records, utility_bills: [electricity, { ...water, paid_on: "2026-01-05" }] }).due).toBe(10725);
  });
});
