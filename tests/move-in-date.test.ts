import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { moveInDatePreview } from "../src/lib/move-in-date";
import { MoveInDateForm } from "../src/components/move-in-date-form";
import { emptyData, type Data, type Tenancy } from "../src/lib/types";

const tenancy: Tenancy = { id: "t", unit_id: "u", tenant_id: "resident", start_date: "2025-02-15", end_date: null, rent_amount: 10000, deposit: 1000, due_day: 5 };
const data: Data = { ...emptyData, tenancies: [tenancy], rent_records: [
  { id: "feb", tenancy_id: "t", unit_id: "u", month: "2025-02-01", amount_due: 11000, due_date: "2025-02-05" },
  { id: "mar", tenancy_id: "t", unit_id: "u", month: "2025-03-01", amount_due: 12000, due_date: "2025-03-05" },
] };
describe("move-in date editing", () => {
  it("previews added earlier months without rewriting existing snapshots", () => {
    expect(moveInDatePreview(tenancy, "2024-12-20", data)).toEqual({ error: "", addedMonths: 2, removedMonths: 0 });
    expect(moveInDatePreview(tenancy, "2025-02-01", data)).toEqual({ error: "", addedMonths: 0, removedMonths: 0 });
    expect(data.rent_records.map((record) => record.amount_due)).toEqual([11000, 12000]);
  });
  it("previews only rent records before the corrected move-in month for removal", () => {
    expect(moveInDatePreview(tenancy, "2025-03-05", data)).toEqual({ error: "", addedMonths: 0, removedMonths: 1 });
  });
  it.each([null, "2025-02-20"])("protects payment history including a reversal dated %s", (voided_at) => {
    const paid: Data = { ...data, payments: [{ id: "p", rent_record_id: "feb", amount: 1000, paid_on: "2025-02-16", mode: "cash", reference: "", note: "", voided_at, void_reason: voided_at ? "Correction" : null, created_at: "2025-02-16" }] };
    expect(moveInDatePreview(tenancy, "2025-03-01", paid).error).toContain("payment history");
    expect(moveInDatePreview(tenancy, "2025-02-20", paid).error).toBe("");
  });
  it("rejects invalid/future dates and dates after a recorded move-out", () => {
    for (const date of ["", "2025-02-30", "1999-01-01", "2999-01-01"]) expect(moveInDatePreview(tenancy, date, data).error).toBeTruthy();
    expect(moveInDatePreview({ ...tenancy, end_date: "2025-03-05" }, "2025-03-06", data).error).toContain("move-out");
  });
  it("rejects overlapping tenancies while allowing a boundary on the previous move-out day", () => {
    const other = { ...tenancy, id: "previous", start_date: "2024-12-01", end_date: "2025-01-10" };
    const history = { ...data, tenancies: [other, tenancy] };
    expect(moveInDatePreview(tenancy, "2025-01-09", history).error).toContain("overlaps");
    expect(moveInDatePreview(tenancy, "2025-01-10", history).error).toBe("");
  });
  it("renders the current date, date input, and financial consequences before saving", () => {
    const html = renderToStaticMarkup(createElement(MoveInDateForm, { tenancy, data, onSaved: async () => {} }));
    expect(html).toContain('value="2025-02-15"');
    expect(html).toContain("Save move-in date");
    expect(html).toContain("₹10,000");
    expect(html).toContain("full months");
    expect(html).toContain("Existing payments and utility bills are kept");
  });
});
