import { csvRecords } from "./csv";
import { electricityAmount, utilityBillSchema, utilityMonthSchema } from "./utilities";
import { rpc } from "./supabase";
import type { Data, UtilityBill } from "./types";

export const electricityCSVHeaders = ["Apartment Name", "Flat Number", "Meter Readings"];
export const electricityCSVTemplate = electricityCSVHeaders.join(",") + "\n";
export type ElectricityImportRow = {
  line: number; apartment: string; flat: string; unitId: string; month: string;
  consumedUnits: number; rate: number; amount: number; version: number; previousAmount?: number;
};
export type ElectricityImportPreview = { line: number; row?: ElectricityImportRow; error?: string };

export function validateElectricityImport(source: string, data: Data, bills: UtilityBill[], month: string, rate: string): ElectricityImportPreview[] {
  const selectedMonth = utilityMonthSchema.safeParse(month);
  if (!selectedMonth.success) throw new Error(selectedMonth.error.issues[0].message);
  const records = csvRecords(source);
  const first = records[0]?.cells;
  const title = first?.[0]?.trim().match(/^electricity\s+bill(?:\s*\(([^)]+)\))?$/i);
  if (title && first.slice(1).every((cell) => !cell.trim())) {
    if (title[1]) {
      const titleDate = title[1].trim().match(/^([a-z]+)(?:[\s-]+(\d{4}))?$/i);
      const monthNames = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
      const monthIndex = monthNames.findIndex((name) => name === titleDate?.[1].toLowerCase() || name.slice(0, 3) === titleDate?.[1].toLowerCase());
      if (monthIndex < 0) throw new Error("Use a title such as Electricity bill(Nov), or remove the title row.");
      if (Number(month.slice(5, 7)) !== monthIndex + 1 || (titleDate?.[2] && month.slice(0, 4) !== titleDate[2]))
        throw new Error(`The sheet title says ${title[1]}. Select that billing month and confirm the year before importing.`);
    }
    records.shift();
  }
  const [header, ...rows] = records;
  if (!header) throw new Error("CSV is empty");
  const names = header.cells.map((cell) => cell.trim().toLowerCase());
  if (names.length !== 3 || new Set(names).size !== 3 || electricityCSVHeaders.some((name) => !names.includes(name.toLowerCase())))
    throw new Error(`Use exactly these columns: ${electricityCSVHeaders.join(", ")}`);
  if (!rows.length) throw new Error("The CSV has no electricity rows. Fill in the template before importing.");
  if (rows.length > 500) throw new Error("Import at most 500 rows at a time");
  const inputs = rows.map(({ cells, line }) => ({ line, cells, input: Object.fromEntries(names.map((name, i) => [name, cells[i]?.trim() ?? ""])) }));
  const key = (input: Record<string, string>) => JSON.stringify([input["apartment name"].toLowerCase(), input["flat number"].toLowerCase()]);
  const counts = new Map<string, number>();
  for (const { input } of inputs) counts.set(key(input), (counts.get(key(input)) ?? 0) + 1);
  return inputs.map(({ line, cells, input }) => {
    if (cells.length !== names.length) return { line, error: "Column count does not match the header" };
    const apartmentName = input["apartment name"], flat = input["flat number"];
    if (!apartmentName || !flat) return { line, error: "Enter Apartment Name and Flat Number on every row" };
    if (counts.get(key(input))! > 1) return { line, error: `${apartmentName} · ${flat}: Duplicate flat in this CSV. Correct both readings before importing this flat.` };
    const apartment = data.apartments.find((item) => item.name.trim().toLowerCase() === apartmentName.toLowerCase());
    const unit = data.units.find((item) => item.apartment_id === apartment?.id && item.flat_number.trim().toLowerCase() === flat.toLowerCase());
    if (!unit) return { line, error: `${apartmentName} · ${flat}: Flat not found. Add or import it in Units first.` };
    const existing = bills.find((bill) => bill.unit_id === unit.id && bill.kind === "electricity" && bill.month === month);
    if (!unit.active && !existing) return { line, error: `${apartmentName} · ${flat}: Cannot create a bill for an inactive flat` };
    if (existing?.paid_on) return { line, error: `${apartmentName} · ${flat}: Bill is already paid. Reverse its payment before changing it.` };
    const parsed = utilityBillSchema.safeParse({ kind: "electricity", month, consumed_units: input["meter readings"], unit_rate: rate });
    if (!parsed.success) return { line, error: `${apartmentName} · ${flat}: ${parsed.error.issues.map((issue) => issue.message).join("; ")}` };
    if (parsed.data.kind !== "electricity") throw new Error("Expected an electricity bill");
    const { consumed_units, unit_rate } = parsed.data;
    return { line, row: { line, apartment: apartment!.name, flat: unit.flat_number, unitId: unit.id, month,
      consumedUnits: consumed_units, rate: unit_rate, amount: electricityAmount(consumed_units, unit_rate),
      version: existing?.version ?? 0, previousAmount: existing?.amount } };
  });
}

export async function saveElectricityImport(rows: ElectricityImportRow[]) {
  const report: { line: number; ok: boolean; error?: string }[] = [];
  for (const row of rows) {
    try {
      await rpc("save_utility_bill", { p_unit: row.unitId, p_kind: "electricity", p_month: row.month,
        p_version: row.version, p_units: row.consumedUnits, p_rate: row.rate, p_amount: null });
      report.push({ line: row.line, ok: true });
    } catch (error) { report.push({ line: row.line, ok: false, error: error instanceof Error ? error.message : "Could not save this bill. Refresh and retry." }); }
  }
  return report;
}
