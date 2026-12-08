import { z } from "zod";
import { dateSchema } from "./validation";
import { istToday, monthOf } from "./rules";
import type { Data, UtilityBill, UtilityKind } from "./types";

// Parse two decimal places into integers before multiplying to avoid floating-point money errors.
export const decimalValue = z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/, "Enter a non-negative number with at most 2 decimal places")
  .transform(Number).refine((value) => Number.isFinite(value) && value <= 10000000, "Use a value up to 10,000,000");
export const electricityRateSchema = decimalValue.refine((value) => value > 0 && value <= 10000, "Enter a rate greater than zero and no more than ₹10,000 per unit");
export const utilityMonthSchema = dateSchema.refine((value) => value.endsWith("-01") && value >= "2000-01-01" && value <= monthOf(istToday()), "Choose a month from 2000 through this month");
export function electricityAmount(units: number, rate: number) {
  return Math.round(Math.round(units * 100) * Math.round(rate * 100) / 100) / 100;
}
export const utilityBillSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("electricity"), month: utilityMonthSchema, consumed_units: decimalValue, unit_rate: electricityRateSchema }),
  z.object({ kind: z.literal("water"), month: utilityMonthSchema, amount: decimalValue }),
]).superRefine((bill, context) => {
  if (bill.kind === "electricity" && electricityAmount(bill.consumed_units, bill.unit_rate) > 10000000)
    context.addIssue({ code: "custom", path: ["consumed_units"], message: "The calculated bill must not exceed ₹10,000,000" });
});
export const utilityRupees = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
export function utilityRows(data: Data, bills: UtilityBill[], month: string, kind: UtilityKind, apartmentId = "") {
  return data.units.filter((unit) => (!apartmentId || unit.apartment_id === apartmentId)
    && (unit.active || bills.some((bill) => bill.unit_id === unit.id && bill.month === month && bill.kind === kind)))
    .map((unit) => ({ unit, apartment: data.apartments.find((item) => item.id === unit.apartment_id), bill: bills.find((item) => item.unit_id === unit.id && item.month === month && item.kind === kind) }))
    .sort((a, b) => (a.apartment?.name ?? "").localeCompare(b.apartment?.name ?? "") || a.unit.flat_number.localeCompare(b.unit.flat_number, undefined, { numeric: true }));
}
