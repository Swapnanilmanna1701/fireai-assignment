import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseCSV, toCSV, validateImport, unitCSVTemplate } from "../src/lib/csv";
import { unitSchema } from "../src/lib/validation";
const header =
  "apartment_name,flat_number,resident_name,phone,email,room_type,allotted_rent,start_date\n";
const detailedHeader = "apartment_name,room_number,unit_type,monthly_rent,start_date,resident_name,phone,email\n";
const legacyUnitTemplate = "Table 1\nApartment Name,Unit Number,Type\n";
const defaults = { rent: "8000", startDate: "2026-01-01" };
const valid =
  "Test property,T1,Test resident,9000000000,,3BHK,10000,2026-01-01";
describe("CSV import", () => {
  it("ships the same standard template as the download button", () => {
    expect(readFileSync(new URL("../public/rent_units.csv", import.meta.url), "utf8")).toBe(unitCSVTemplate);
    expect(unitCSVTemplate).toBe("Units\nApartment Name,Unit Number,Type,No. Of Residants,Base Rent\n");
  });
  it.each(["Units\r\n", "Table 1\r\n", ""])("imports the five-column Numbers sheet with title %j", (title) => {
    const rows = validateImport("\uFEFF" + title + "Apartment Name,Unit Number,Type,No. Of Residants,Base Rent\r\nExample Apartments,001,2BHK,2,13000\r\n,302,3 bhk,3,17000", [], { ...defaults, rent: "1", rowRents: { 3: "2", 4: "3" } });
    expect(rows.every((row) => row.needsSetup && !row.error)).toBe(true);
    expect(rows.map((row) => row.row)).toMatchObject([
      { apartment_name: "Example Apartments", flat_number: "001", room_type: "2BHK", resident_count: 2, allotted_rent: 13000, start_date: defaults.startDate, resident_name: "" },
      { apartment_name: "Example Apartments", flat_number: "302", room_type: "3BHK", resident_count: 3, allotted_rent: 17000 },
    ]);
  });
  it("accepts reordered sheet columns and the corrected Residents spelling", () => {
    const rows = validateImport("Base Rent,No. Of Residents,Type,Unit Number,Apartment Name\n0,0,1BHK,001,Example", [], defaults);
    expect(rows[0].row).toMatchObject({ allotted_rent: 0, resident_count: 0, flat_number: "001" });
  });
  it.each(["", " ", "-1", "2.5", "two", "2147483648"])("rejects invalid sheet headcount %j", (count) => {
    const row = validateImport(unitCSVTemplate + `Example,001,2BHK,${count},13000`, [], defaults)[0];
    expect(row.row).toBeUndefined();
    expect(row.error).toContain("No. Of Residants");
  });
  it.each(["", "-1", "13000.5", "₹13000"])("rejects invalid sheet base rent %j without applying defaults", (rent) => {
    const row = validateImport(unitCSVTemplate + `Example,001,2BHK,2,${rent}`, [], defaults)[0];
    expect(row.row).toBeUndefined();
    expect(row.error).toContain("Base Rent");
  });
  it("requires a date, checks five-column duplicates and rejects missing or ambiguous columns", () => {
    expect(validateImport(unitCSVTemplate + "Example,001,2BHK,2,13000")[0].error).toContain("vacancy tracking date");
    const rows = validateImport(unitCSVTemplate + "Example,001,2BHK,2,13000\n,001,2BHK,2,13000", [], defaults);
    expect(rows[1].error).toContain("Duplicate");
    expect(validateImport(unitCSVTemplate + "Example,001,2BHK,2", [], defaults)[0].error).toContain("Column count");
    expect(() => validateImport("Apartment Name,Unit Number,Type,No. Of Residants,Base Rent,Monthly Rent,Start Date\nExample,1,2BHK,2,13000,14000,2026-01-01")).toThrow("Duplicate column");
  });
  it.each(["1 bhk", "2bhk", "3BHK", "Small unit"])("uses shared manual/CSV validation for %s", (type) => {
    const input = { apartment_name: " Example Apartments ", flat_number: " 001 ", room_type: type, allotted_rent: "8000", start_date: "2026-01-01" };
    const manual = unitSchema.parse(input);
    const imported = validateImport(detailedHeader + ` Example Apartments , 001 ,${type},8000,2026-01-01,,,`)[0].row!;
    expect(imported).toMatchObject(manual);
    expect(manual).toMatchObject({ apartment_name: "Example Apartments", flat_number: "001", allotted_rent: 8000 });
    expect(manual.room_type).toBe(type === "Small unit" ? type : `${type[0]}BHK`);
  });
  it("accepts reordered standard headers and omitted resident columns for vacant units", () => {
    const [result] = validateImport("Unit Type,Room Number,Apartment Name,Start Date,Monthly Rent\n2BHK,102,Example Apartments,2026-01-01,12000");
    expect(result.row).toMatchObject({ room_type: "2BHK", flat_number: "102", resident_name: "", phone: "", email: "" });
  });
  it("rejects ambiguous aliases, unknown columns, and templates without records", () => {
    expect(() => validateImport("")).toThrow("CSV is empty");
    expect(() => validateImport(detailedHeader.trim() + ",flat_number\nExample,101,1BHK,8000,2026-01-01,,,,101")).toThrow("Duplicate column");
    expect(() => validateImport(detailedHeader.trim() + ",tenant_name\nExample,101,1BHK,8000,2026-01-01,,,,Ignored Name")).toThrow("Unknown column");
    expect(() => validateImport(unitCSVTemplate)).toThrow("no unit rows");
  });
  it("validates manual units before a write and shows the submitted CSV column names", () => {
    const input = { apartment_name: "Example", flat_number: "101", room_type: "1BHK", allotted_rent: "8000", start_date: "2026-01-01" };
    for (const invalid of [{ apartment_name: " " }, { flat_number: " " }, { room_type: " " }, { allotted_rent: "" }, { allotted_rent: "1.5" }, { start_date: "2999-01-01" }]) {
      expect(unitSchema.safeParse({ ...input, ...invalid }).success).toBe(false);
    }
    expect(validateImport(detailedHeader + "Example,101,1BHK,,2026-01-01,,,")[0].error).toContain("monthly_rent");
    expect(validateImport(detailedHeader + "Example,101,,8000,2026-01-01,,,")[0].error).toContain("unit_type");
  });
  it("accepts the Table 1 title and carries apartment names down within each group", () => {
    const rows = validateImport("\uFEFFTable 1\r\nApartment Name,Unit Number,Type\r\nFirst Building,101,2BHK\r\n,102,2 bhk\r\nSecond Building,101,3BHK\r\n,102,1BHK", [], defaults);
    expect(rows.map((row) => row.line)).toEqual([3, 4, 5, 6]);
    expect(rows.map((row) => row.row?.apartment_name)).toEqual(["First Building", "First Building", "Second Building", "Second Building"]);
    expect(rows.map((row) => row.row?.room_type)).toEqual(["2BHK", "2BHK", "3BHK", "1BHK"]);
    expect(rows.every((row) => row.needsSetup && !row.error && row.row?.resident_name === "")).toBe(true);
  });
  it("also accepts the three-column sheet without its optional title", () => {
    const rows = validateImport("Apartment Name,Unit Number,Type\nFirst Building,001,1BHK\n,002,2BHK", [], defaults);
    expect(rows[0]).toMatchObject({ line: 2, row: { flat_number: "001", allotted_rent: 8000, start_date: "2026-01-01" } });
    expect(rows[1].row?.apartment_name).toBe("First Building");
  });
  it("keeps physical line numbers after blank lines and quoted multiline apartment names", () => {
    const source = "Table 1\r\nApartment Name,Unit Number,Type\r\n\r\n\"First\r\nBuilding\",101,2BHK\r\n,102,3BHK";
    const rows = validateImport(source, [], { ...defaults, rowRents: { 6: "12000" } });
    expect(rows.map((row) => row.line)).toEqual([4, 6]);
    expect(rows.map((row) => row.row?.allotted_rent)).toEqual([8000, 12000]);
  });
  it("does not invent rents or dates and supports individual rent overrides", () => {
    const source = legacyUnitTemplate + "First Building,101,2BHK\n,102,3BHK";
    expect(validateImport(source).every((row) => !row.row && row.error?.includes("monthly rent"))).toBe(true);
    const rows = validateImport(source, [], { ...defaults, rowRents: { 4: "12000" } });
    expect(rows.map((row) => row.row?.allotted_rent)).toEqual([8000, 12000]);
    expect(validateImport(source, [], { ...defaults, rowRents: { 4: "" } })[1].error).toContain("monthly rent");
    expect(validateImport(source, [], { ...defaults, rent: "8.5" })[0].row).toBeUndefined();
    expect(validateImport(source, [], { ...defaults, startDate: "2999-01-01" })[0].row).toBeUndefined();
  });
  it("requires an explicit first apartment and never reuses a previous file's apartment", () => {
    validateImport(legacyUnitTemplate + "First Building,101,2BHK", [], defaults);
    expect(validateImport(legacyUnitTemplate + ",102,2BHK", [], defaults)[0].error).toContain("Apartment Name");
  });
  it("prevents an invalid group row from assigning later flats to the wrong building", () => {
    const rows = validateImport(legacyUnitTemplate + "First Building,101,2BHK\nSecond Building,201\n,202,2BHK", [], defaults);
    expect(rows[0].row).toBeDefined();
    expect(rows[1].error).toContain("Column count");
    expect(rows[2].error).toContain("Apartment Name");
  });
  it("checks inherited apartment/flat duplicates while allowing the next valid flat", () => {
    const rows = validateImport(legacyUnitTemplate + "First Building,101,2BHK\n,101,2BHK\n,102,2BHK", ["first building/101"], defaults);
    expect(rows[0].error).toContain("Duplicate");
    expect(rows[1].error).toContain("Duplicate");
    expect(rows[2].row?.flat_number).toBe("102");
  });
  it("does not apply unit-only defaults or apartment carry-down to detailed CSVs", () => {
    const rows = validateImport(header + valid + "\n" + valid.replace("Test property", "").replace("T1", "T2"), [], { rent: "1", startDate: "2025-01-01" });
    expect(rows[0].row).toMatchObject({ allotted_rent: 10000, start_date: "2026-01-01", resident_name: "Test resident" });
    expect(rows[0].needsSetup).toBe(false);
    expect(rows[1].error).toContain("apartment_name");
  });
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
