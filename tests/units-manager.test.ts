import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { UnitsManager } from "../src/components/units-manager";
import { UnitForm } from "../src/components/forms";
import { unitOccupancy } from "../src/lib/rules";
import { apartmentNameSchema } from "../src/lib/validation";
import { emptyData, type Data } from "../src/lib/types";

const data: Data = {
  ...emptyData,
  apartments: [{ id: "a1", name: "First apartment" }, { id: "a2", name: "Second apartment" }],
  units: [
    { id: "u1", apartment_id: "a1", flat_number: "101", unit_type: "1BHK", allotted_rent: 8000, next_rent: null, next_rent_month: null, active: true },
    { id: "u2", apartment_id: "a1", flat_number: "102", unit_type: "2BHK", allotted_rent: 12000, next_rent: null, next_rent_month: null, active: true },
    { id: "u3", apartment_id: "a2", flat_number: "301", unit_type: "3BHK", allotted_rent: 18000, next_rent: null, next_rent_month: null, active: true },
  ],
  tenants: [{ id: "old", full_name: "Previous Resident", phone: "9000000000", email: null }, { id: "current", full_name: "Current Resident", phone: "9000000001", email: null }],
  tenancies: [
    { id: "old-tenancy", unit_id: "u1", tenant_id: "old", start_date: "2025-01-01", end_date: "2025-03-01", rent_amount: 8000, deposit: 0, due_day: 5 },
    { id: "current-tenancy", unit_id: "u2", tenant_id: "current", start_date: "2025-02-01", end_date: null, rent_amount: 12000, deposit: 0, due_day: 5 },
  ],
  rent_records: [{ id: "unpaid", unit_id: "u1", tenancy_id: "old-tenancy", month: "2025-02-01", amount_due: 8000, due_date: "2025-02-05" }],
};
const props = { data, apartment: data.apartments[0], loaded: true, onSelectApartment: () => {}, onMoveIn: () => {}, onMoveOut: () => {}, onDetails: () => {}, onDeleteApartment: () => {} };

describe("apartment and unit management", () => {
  it("validates and trims apartment names", () => {
    expect(apartmentNameSchema.parse("  Green View  ")).toBe("Green View");
    for (const name of ["", " \t\n ", "x".repeat(151), null]) expect(apartmentNameSchema.safeParse(name).success).toBe(false);
  });
  it("treats a moved-out flat as vacant even when the previous resident owes rent", () => {
    expect(unitOccupancy(data.units[0], data, "2025-03-01")).toMatchObject({ occupied: false, resident: undefined });
    expect(unitOccupancy(data.units[0], data, "2025-02-28")).toMatchObject({ occupied: true, resident: { full_name: "Previous Resident" } });
  });
  it("treats an active tenancy as occupied without relying on generated rent or resident data", () => {
    expect(unitOccupancy(data.units[1], data, "2025-03-01")).toMatchObject({ occupied: true, resident: { full_name: "Current Resident" } });
    expect(unitOccupancy(data.units[1], { ...data, tenants: [], rent_records: [] }, "2025-03-01").occupied).toBe(true);
    expect(unitOccupancy(data.units[1], data, "2025-01-01").occupied).toBe(false);
  });
  it("shows only the selected apartment's flats with separate vacancy controls", () => {
    const html = renderToStaticMarkup(createElement(UnitsManager, props));
    expect(html).toContain('<table role="table">');
    expect(html).toContain("Flat number");
    expect(html).toContain("Flat type");
    expect(html).toContain("Recorded headcount");
    expect(html).toContain("Delete apartment");
    expect(html).toContain("2 flats · 1 occupied · 1 vacant");
    expect(html).toContain("1BHK");
    expect(html).toContain("2BHK");
    expect(html).not.toContain("3BHK");
    expect(html).toContain("Mark occupied");
    expect(html).toContain("Mark vacant");
    expect(html).not.toContain("Previous Resident");
  });
  it("shows imported headcounts without changing tenancy-based occupancy", () => {
    const units = data.units.map((unit, i) => ({ ...unit, resident_count: i === 0 ? 2 : 0 }));
    const html = renderToStaticMarkup(createElement(UnitsManager, { ...props, data: { ...data, units } }));
    expect(html).toContain('Recorded headcount</span>2</td>');
    expect(html).toContain('Recorded headcount</span>0</td>');
    expect(html).toContain("2 flats · 1 occupied · 1 vacant");
  });
  it("supports empty apartments and distinguishes loading from an empty table", () => {
    expect(renderToStaticMarkup(createElement(UnitsManager, { ...props, data: { ...data, units: [] } }))).toContain("No flats in this apartment yet");
    expect(renderToStaticMarkup(createElement(UnitsManager, { ...props, loaded: false }))).toContain("Waiting for unit records");
    expect(renderToStaticMarkup(createElement(UnitsManager, { ...props, apartment: undefined, data: emptyData }))).toContain("Add your first apartment");
  });
  it("preselects the chosen apartment in the add-unit dropdown", () => {
    const html = renderToStaticMarkup(createElement(UnitForm, { data, apartmentId: "a2", onSaved: async () => {} }));
    expect(html).toContain('<select name="apartment"');
    expect(html).toContain('<option value="Second apartment" selected="">');
  });
});
