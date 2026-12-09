import { csvRecords } from "./csv";
import { electricityAmount, utilityBillSchema, utilityMonthSchema } from "./utilities";
import { rpc } from "./supabase";
import type { Data, UtilityBill, UtilityKind } from "./types";

export const utilityCSVHeaders = {
  electricity: ["Apartment Name", "Flat Number", "Meter Readings"],
  water: ["Apartment Name", "Unit Number", "Water Bill(Rs)"],
};
export const utilityCSVTemplates = {
  electricity: utilityCSVHeaders.electricity.join(",") + "\n",
  water: utilityCSVHeaders.water.join(",") + "\n",
};
export type UtilityImportRow = {
  line: number; kind: UtilityKind; apartment: string; flat: string; unitId: string; month: string;
  consumedUnits: number | null; rate: number | null; amount: number; version: number; previousAmount?: number;
};
export type UtilityImportPreview = { line: number; row?: UtilityImportRow; error?: string };

export function validateUtilityImport(source: string, data: Data, bills: UtilityBill[], month: string, kind: UtilityKind, rate = ""): UtilityImportPreview[] {
  const selectedMonth = utilityMonthSchema.safeParse(month);
  if (!selectedMonth.success) throw new Error(selectedMonth.error.issues[0].message);
  const headers = utilityCSVHeaders[kind];
  const flatColumn = headers[1].toLowerCase();
  const records = csvRecords(source);
  const first = records[0]?.cells;
  const title = kind === "electricity" && first?.[0]?.trim().match(/^electricity\s+bill(?:\s*\(([^)]+)\))?$/i);
  if (title && first.slice(1).every((cell) => !cell.trim())) {
    if (title[1]) {
      const titleDate = title[1].trim().match(/^([a-z]+)(?:[\s-]+(\d{4}))?$/i);
      const monthNames = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
      const monthIndex = monthNames.findIndex((name) => name === titleDate?.[1].toLowerCase() || name.slice(0, 3) === titleDate?.[1].toLowerCase());
      if (monthIndex < 0) throw new Error("Use a title such as Electricity bill(Nov), or remove the title row.");
      if (Number(month.slice(5, 7)) !== monthIndex + 1 || (titleDate?.[2] && month.slice(0, 4) !== titleDate[2]))
        throw new Error(`The sheet title says ${title[1]}. Select that usage month and confirm the year before importing.`);
    }
    records.shift();
  }
  const [header, ...rows] = records;
  if (!header) throw new Error("CSV is empty");
  const names = header.cells.map((cell) => cell.trim().toLowerCase());
  if (names.length !== 3 || new Set(names).size !== 3 || headers.some((name) => !names.includes(name.toLowerCase())))
    throw new Error(`Use exactly these columns: ${headers.join(", ")}`);
  if (!rows.length) throw new Error(`The CSV has no ${kind} rows. Fill in the template before importing.`);
  if (rows.length > 500) throw new Error("Import at most 500 rows at a time");
  const inputs = rows.map(({ cells, line }) => ({ line, cells, input: Object.fromEntries(names.map((name, i) => [name, cells[i]?.trim() ?? ""])) }));
  const key = (input: Record<string, string>) => JSON.stringify([input["apartment name"].toLowerCase(), input[flatColumn].toLowerCase()]);
  const counts = new Map<string, number>();
  for (const { input } of inputs) counts.set(key(input), (counts.get(key(input)) ?? 0) + 1);
  return inputs.map(({ line, cells, input }) => {
    if (cells.length !== names.length) return { line, error: "Column count does not match the header" };
    const apartmentName = input["apartment name"], flat = input[flatColumn];
    if (!apartmentName || !flat) return { line, error: `Enter Apartment Name and ${headers[1]} on every row` };
    if (counts.get(key(input))! > 1) return { line, error: `${apartmentName} · ${flat}: Duplicate flat in this CSV. Correct both rows before importing this flat.` };
    const apartment = data.apartments.find((item) => item.name.trim().toLowerCase() === apartmentName.toLowerCase());
    const unit = data.units.find((item) => item.apartment_id === apartment?.id && item.flat_number.trim().toLowerCase() === flat.toLowerCase());
    if (!unit) return { line, error: `${apartmentName} · ${flat}: Flat not found. Add or import it in Units first.` };
    const existing = bills.find((bill) => bill.unit_id === unit.id && bill.kind === kind && bill.month === month);
    if (!unit.active && !existing) return { line, error: `${apartmentName} · ${flat}: Cannot create a bill for an inactive flat` };
    if (existing?.paid_on) return { line, error: `${apartmentName} · ${flat}: Bill is already paid. Reverse its payment before changing it.` };
    const parsed = utilityBillSchema.safeParse(kind === "electricity"
      ? { kind, month, consumed_units: input["meter readings"], unit_rate: rate }
      : { kind, month, amount: input["water bill(rs)"] });
    if (!parsed.success) return { line, error: `${apartmentName} · ${flat}: ${parsed.error.issues.map((issue) => issue.message).join("; ")}` };
    const bill = parsed.data;
    return { line, row: { line, kind, apartment: apartment!.name, flat: unit.flat_number, unitId: unit.id, month,
      consumedUnits: bill.kind === "electricity" ? bill.consumed_units : null,
      rate: bill.kind === "electricity" ? bill.unit_rate : null,
      amount: bill.kind === "electricity" ? electricityAmount(bill.consumed_units, bill.unit_rate) : bill.amount,
      version: existing?.version ?? 0, previousAmount: existing?.amount } };
  });
}

export async function saveUtilityImport(rows: UtilityImportRow[]) {
  const report: { line: number; ok: boolean; error?: string }[] = [];
  for (const row of rows) {
    try {
      await rpc("save_utility_bill", { p_unit: row.unitId, p_kind: row.kind, p_month: row.month,
        p_version: row.version, p_units: row.consumedUnits, p_rate: row.rate, p_amount: row.kind === "water" ? row.amount : null });
      report.push({ line: row.line, ok: true });
    } catch (error) { report.push({ line: row.line, ok: false, error: error instanceof Error ? error.message : "Could not save this bill. Refresh and retry." }); }
  }
  return report;
}
