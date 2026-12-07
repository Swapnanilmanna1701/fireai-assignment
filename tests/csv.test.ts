import { describe, it, expect } from "vitest";
import { parseCSV, toCSV, validateImport } from "../src/lib/csv";
const header =
  "apartment_name,flat_number,resident_name,phone,email,room_type,allotted_rent,start_date\n";
const valid =
  "Test property,T1,Test resident,9000000000,,3BHK,10000,2026-01-01";
describe("CSV import", () => {
  it("handles BOM, quoted commas, escaped quotes and newlines", () => {
    expect(parseCSV('\uFEFFa,b\r\n"one,two","said ""yes""\nagain"')).toEqual([
      ["a", "b"],
      ["one,two", 'said "yes"\nagain'],
    ]);
  });
  it("rejects duplicate rows while accepting the rest", () => {
    const rows = validateImport(
      header + valid + "\n" + valid + "\n" + valid.replace("T1", "T2"),
    );
    expect(rows.filter((r) => r.row)).toHaveLength(2);
    expect(rows[1].error).toMatch(/Duplicate/);
  });
  it("checks existing units case-insensitively", () => {
    expect(
      validateImport(header + valid, ["test property/t1"])[0].error,
    ).toMatch(/Duplicate/);
  });
  it("validates whole rupees, occupied phone, dates and headers", () => {
    expect(
      validateImport(header + valid.replace("10000", "10.5"))[0].error,
    ).toMatch(/allotted_rent/);
    expect(
      validateImport(header + valid.replace("9000000000", ""))[0].error,
    ).toMatch(/phone/);
    expect(
      validateImport(header + valid.replace("2026-01-01", "2026-02-30"))[0]
        .error,
    ).toMatch(/date/);
    expect(() => validateImport("bad,header\na,b")).toThrow(/Missing column/);
  });
  it("rejects blank rent instead of treating it as zero", () => {
    expect(
      validateImport(header + valid.replace("10000", ""))[0].error,
    ).toMatch(/allotted_rent/);
  });
  it("reports malformed CSV and neutralizes spreadsheet formulas", () => {
    expect(() => parseCSV('a\n"unterminated')).toThrow(/Unclosed/);
    expect(() => parseCSV('a\n"value"oops')).toThrow(/Unexpected/);
    expect(toCSV([['=HYPERLINK("x")', "safe"]])).toContain("'=HYPERLINK");
  });
});
