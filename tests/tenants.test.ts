import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TenantsManager } from "../src/components/tenants-manager";
import { UnitsManager } from "../src/components/units-manager";
import { parseCSV, tenantCSVHeaders, tenantCSVTemplate, toCSV, validateTenantImport } from "../src/lib/csv";
import { emptyData, type Data } from "../src/lib/types";

const data: Data = {
  ...emptyData,
  apartments: [{ id: "a", name: "Example Apartments" }],
  units: [{ id: "u", apartment_id: "a", flat_number: "001", unit_type: "2BHK", allotted_rent: 12000, next_rent: null, next_rent_month: null, active: true }],
  vacancies: [{ id: "v", unit_id: "u", start_date: "2025-01-01", end_date: null, flagged_at: null, rent_at_start: 12000, days_vacant: null, estimated_loss: null }],
};
const occupied: Data = {
  ...data,
  tenants: [{ id: "t", full_name: "Current Resident", phone: "", email: null }],
  tenancies: [{ id: "te", tenant_id: "t", unit_id: "u", start_date: "2025-01-01", end_date: null, rent_amount: 10000, deposit: 0, due_day: 5 }],
  vacancies: [],
};
const legacyTemplate = "Name,Apartment Name,Flat number,Rent,Flat Type\n";
const csv = legacyTemplate + '"Resident, One",Example Apartments,001,12000,2 bhk';
const parse = (source = csv, records = data, date = "2025-01-01") => validateTenantImport(source, records, date);

describe("tenant CSV", () => {
  it("matches all six Numbers headers and its title", () => {
    expect(tenantCSVTemplate).toBe("Tenets\nName,Apartment Name,Flat number,Phone number (+91),Date of Join,Email(Optional)\n");
    const row = parse(tenantCSVTemplate + "Resident One,Example Apartments,001,9876543210,,one@example.test")[0];
    expect(row).toMatchObject({ line: 3, sync: true, action: "Move in", row: {
      unit_id: "u", expected_tenancy_id: null, phone: "+919876543210", email: "one@example.test",
      allotted_rent: 12000, room_type: "2BHK", start_date: "2025-01-01",
    } });
  });
  it.each(["Tenets\r\n", "Tenants\r\n", "Table 1\r\n", ""])("supports tenant sheet title %j and individual dates", (title) => {
    const rows = parse("\uFEFF" + title + tenantCSVHeaders.join(",") + "\r\nResident One,example apartments,001,+91 98765 43210,02/01/2025,");
    expect(rows[0].row).toMatchObject({ start_date: "2025-01-02", phone: "+919876543210", email: "" });
  });
  it("requires an existing active unit and a valid vacancy date", () => {
    const source = tenantCSVTemplate + "Resident One,Example Apartments,001,9876543210,,";
    expect(parse(source, emptyData)[0].error).toContain("Units first");
    expect(parse(source, { ...data, units: [{ ...data.units[0], active: false }] })[0].error).toContain("inactive");
    expect(parse(source, data, "2024-12-31")[0].error).toContain("vacancy start");
  });
  it.each([
    "Resident One,Example Apartments,001,abc,2025-01-01,",
    "Resident One,Example Apartments,001,9876543210,31/02/2025,",
    "Resident One,Example Apartments,001,9876543210,2025-01-01,bad-email",
    "Resident One,Example Apartments,001,9876543210,2999-01-01,",
    "Resident One,Example Apartments,001,9876543210,2025-01-01,,extra",
  ])("rejects invalid six-column records: %s", (record) => {
    expect(parse(tenantCSVTemplate + record)[0].error).toBeTruthy();
  });
  it("updates the same tenant with an expected tenancy ID and keeps the original join date", () => {
    const source = tenantCSVTemplate + "current resident,Example Apartments,001,9876543210,,new@example.test";
    expect(parse(source, occupied, "2026-01-01")[0]).toMatchObject({ sync: true, action: "Update contacts", row: {
      expected_tenancy_id: "te", start_date: "2025-01-01", phone: "+919876543210", email: "new@example.test",
    } });
    expect(parse(source.replace("3210,,", "3210,2026-01-01,"), occupied)[0].error).toContain("existing tenancy");
    expect(parse(source.replace("current resident", "Someone Else"), occupied)[0].error).toContain("already occupied");
    expect(parse(source + "\ncurrent resident,Example Apartments,001,9876543210,,", occupied)[1].error).toContain("Duplicate");
  });
  it("round-trips exported contacts including formula-escaped country codes", () => {
    const output = toCSV([tenantCSVHeaders, ["Current Resident", "Example Apartments", "001", "+919876543210", "2025-01-01", "one@example.test"]]);
    expect(output).toContain("'+919876543210");
    expect(parse(output, occupied)[0]).toMatchObject({ action: "Update contacts", row: { phone: "+919876543210", email: "one@example.test", start_date: "2025-01-01" } });
  });
  it("accepts exactly the five requested columns, with no fabricated contact information", () => {
    expect(parse()[0]).toMatchObject({ line: 2, row: { resident_name: "Resident, One", apartment_name: "Example Apartments", flat_number: "001", allotted_rent: 12000, room_type: "2BHK", start_date: "2025-01-01" } });
    expect(parse()[0].row).not.toHaveProperty("phone");
    expect(parse(csv, emptyData)[0].row).toBeDefined();
  });
  it("supports reordered headers, BOM, CRLF, quoted names and physical line numbers", () => {
    const rows = parse('\uFEFFRent,Flat Type,Flat number,Apartment Name,Name\r\n\r\n12000,2BHK,001,Example Apartments,"Resident\r\nOne"');
    expect(rows[0]).toMatchObject({ line: 3, row: { resident_name: "Resident\r\nOne", flat_number: "001" } });
  });
  it("rejects missing, duplicated, unknown headers and oversized or empty sheets", () => {
    for (const source of ["", tenantCSVTemplate, "Name,Name,Flat number,Rent,Flat Type\nA,B,1,1,2BHK", "Name,Apartment Name,Flat number,Rent,Flat Type,Phone\nA,B,1,1,2BHK,1234567", legacyTemplate + "A,B,1,1,2BHK\n".repeat(501)])
      expect(() => parse(source)).toThrow();
  });
  it("rejects invalid names, rent, dates and malformed rows without losing valid rows", () => {
    const rows = parse(legacyTemplate + ',Example Apartments,001,12000,2BHK\nA,B,002,-1,2BHK\nA,B,003,1.5,2BHK\nA,B,004,,2BHK\nA,B,005,1,2BHK,extra\nA,B,006,0,1BHK');
    expect(rows.slice(0, 5).every((row) => row.error)).toBe(true);
    expect(rows[5].row?.allotted_rent).toBe(0);
    for (const date of ["", "2025-02-30", "1999-01-01", "2999-01-01"]) expect(parse(csv, data, date)[0].error).toBeTruthy();
  });
  it("protects occupied or inactive flats and validates vacancy dates and flat types", () => {
    expect(parse(csv, occupied)[0].error).toContain("already occupied");
    expect(parse(csv, { ...data, units: [{ ...data.units[0], active: false }] })[0].error).toContain("inactive");
    expect(parse(csv.replace("2 bhk", "3BHK"))[0].error).toContain("does not match");
    expect(parse(csv, data, "2024-12-31")[0].error).toContain("vacancy start");
    expect(parse(csv, { ...data, vacancies: [] })[0].error).toContain("vacancy start");
  });
  it("rejects case-insensitive duplicates within a sheet", () => {
    const rows = parse(csv + '\nAnother, example apartments ,001,12000,2BHK');
    expect(rows[0].row).toBeDefined();
    expect(rows[1].error).toContain("Duplicate");
  });
  it("exports an import-compatible sheet and escapes spreadsheet formulas", () => {
    const output = toCSV([legacyTemplate.trim().split(","), ['Resident, "One"', "Example Apartments", "001", 12000, "2BHK"]]);
    expect(parse(output)[0].row?.resident_name).toBe('Resident, "One"');
    expect(parse(output)[0].row?.flat_number).toBe("001");
    expect(parseCSV(toCSV([legacyTemplate.trim().split(","), ["=1+1", "@Apartment", "+001", 12000, "2BHK"]]))[1]).toEqual(["'=1+1", "'@Apartment", "'+001", "12000", "2BHK"]);
  });
});

describe("tenants section", () => {
  const render = (records: Data, loaded = true) => renderToStaticMarkup(createElement(TenantsManager, { data: records, loaded, onImport: () => {}, onDetails: () => {}, onSaved: async () => {} }));
  it("shows residents from unit move-ins and removes moved-out residents without depending on rent records", () => {
    expect(render(data)).toContain("No tenants to show");
    const html = render(occupied);
    expect(html).toContain("Current Resident");
    expect(html).toContain("Example Apartments");
    expect(html).toContain("001");
    expect(html).toContain("₹12,000");
    expect(html).toContain("2BHK");
    expect(html).toContain("Import tenants CSV");
    expect(html).toContain("Export tenants CSV");
    expect(html).toContain("Edit move-in date");
    expect(html).toContain("Edit email / phone");
    expect(render({ ...occupied, tenancies: [{ ...occupied.tenancies[0], end_date: "2025-02-01" }] })).not.toContain("Current Resident");
  });
  it("distinguishes unloaded data from an empty tenant list", () => {
    const html = render(emptyData, false);
    expect(html).toContain("Waiting for tenant records");
    expect(html).not.toContain("No tenants to show");
    expect(html).toContain('disabled=""');
  });
  it("renders the same occupancy and contact details in Units and Tenants", () => {
    const records = { ...occupied, tenants: [{ ...occupied.tenants[0], phone: "+919876543210", email: "one@example.test" }] };
    const units = renderToStaticMarkup(createElement(UnitsManager, { data: records, apartment: records.apartments[0], loaded: true,
      onSelectApartment: () => {}, onMoveIn: () => {}, onMoveOut: () => {}, onDetails: () => {}, onDeleteApartment: () => {} }));
    for (const html of [units, render(records)]) {
      expect(html).toContain("Current Resident");
      expect(html).toContain("+919876543210");
      expect(html).toContain("one@example.test");
      expect(html).toContain("2025-01-01");
    }
    expect(units).toContain(">Occupied</span>");
    expect(units).not.toContain(">Vacant</span>");
  });
});
