import { importSchema, tenantImportSchema, type ImportRow } from "./validation";
import type { Data } from "./types";
import { unitOccupancy } from "./rules";
export const tenantCSVHeaders = ["Name", "Apartment Name", "Flat number", "Rent", "Flat Type"];
export const tenantCSVTemplate = tenantCSVHeaders.join(",") + "\n";
export const unitCSVHeaders = ["Apartment Name", "Unit Number", "Type"];
export const unitCSVTemplate = "Table 1\n" + unitCSVHeaders.join(",") + "\n";
const headerAliases: Record<string, string> = {
  unit_number: "flat_number",
  type: "room_type",
  room_number: "flat_number",
  unit_type: "room_type",
  monthly_rent: "allotted_rent",
};
function csvRecords(source: string): { cells: string[]; line: number }[] {
  const rows: { cells: string[]; line: number }[] = [];
  let physicalLine = 1, rowLine = 1;
  let row: string[] = [],
    cell = "",
    quoted = false,
    closed = false;
  source = source.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "\r" || (c === "\n" && source[i - 1] !== "\r")) physicalLine++;
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        closed = true;
      } else cell += c;
    } else if (c === '"') {
      if (cell || closed) throw new Error("Unexpected quote in CSV");
      quoted = true;
    } else if (c === "," || c === "\n" || c === "\r") {
      row.push(cell);
      cell = "";
      closed = false;
      if (c !== ",") {
        if (row.some((v) => v.trim())) rows.push({ cells: row, line: rowLine });
        row = [];
        rowLine = physicalLine;
        if (c === "\r" && source[i + 1] === "\n") i++;
      }
    } else {
      if (closed) throw new Error("Unexpected text after closing quote");
      cell += c;
    }
  }
  if (quoted) throw new Error("Unclosed quote in CSV");
  row.push(cell);
  if (row.some((v) => v.trim())) rows.push({ cells: row, line: rowLine });
  return rows;
}
export function parseCSV(source: string): string[][] {
  return csvRecords(source).map((row) => row.cells);
}
export function validateTenantImport(source: string, data: Data, startDate: string) {
  const [header, ...records] = csvRecords(source);
  if (!header) throw new Error("CSV is empty");
  const names = header.cells.map((cell) => cell.trim().toLowerCase());
  if (names.length !== tenantCSVHeaders.length || new Set(names).size !== names.length
    || tenantCSVHeaders.some((name) => !names.includes(name.toLowerCase())))
    throw new Error(`Use exactly these columns: ${tenantCSVHeaders.join(", ")}`);
  if (!records.length) throw new Error("The CSV has no tenant rows. Fill in the template before importing.");
  if (records.length > 500) throw new Error("Import at most 500 rows at a time");
  const seen = new Set<string>();
  return records.map(({ cells, line }) => {
    if (cells.length !== names.length) return { line, error: "Column count does not match the header" };
    const input = Object.fromEntries(names.map((name, i) => [name, cells[i]]));
    const parsed = tenantImportSchema.safeParse({
      resident_name: input.name, apartment_name: input["apartment name"],
      flat_number: input["flat number"], allotted_rent: input.rent,
      room_type: input["flat type"], start_date: startDate,
    });
    if (!parsed.success) return { line, error: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ") };
    const row = parsed.data;
    const key = JSON.stringify([row.apartment_name.toLowerCase(), row.flat_number.toLowerCase()]);
    if (seen.has(key)) return { line, error: "Duplicate apartment and flat number in this CSV" };
    seen.add(key);
    const apartment = data.apartments.find((item) => item.name.trim().toLowerCase() === row.apartment_name.toLowerCase());
    const unit = data.units.find((item) => item.apartment_id === apartment?.id && item.flat_number.trim().toLowerCase() === row.flat_number.toLowerCase());
    if (unit) {
      if (!unit.active) return { line, error: "This flat is inactive" };
      if (unitOccupancy(unit, data).occupied) return { line, error: "This flat is already occupied. Move out its resident in Units before importing a replacement." };
      if (unit.unit_type.replace(/\s/g, "").toLowerCase() !== row.room_type.replace(/\s/g, "").toLowerCase())
        return { line, error: "Flat Type does not match the existing unit" };
      const vacancy = data.vacancies.find((item) => item.unit_id === unit.id && !item.end_date);
      if (!vacancy || row.start_date < vacancy.start_date)
        return { line, error: "Move-in must be on or after this flat's vacancy start" };
    }
    return { line, row };
  });
}
type ImportDefaults = { rent?: string; startDate?: string; rowRents?: Record<number, string> };
export type ImportPreviewRow = {
  line: number;
  row?: ImportRow;
  error?: string;
  input?: Record<string, string>;
  needsSetup: boolean;
};
export function validateImport(source: string, existing: string[] = [], defaults: ImportDefaults = {}) {
  const records = csvRecords(source);
  const parsedCSV = records.map((record) => record.cells);
  const hasTitle = parsedCSV[0]?.[0]?.trim() === "Table 1" && parsedCSV[0].slice(1).every((cell) => !cell.trim());
  const [headers, ...rows] = hasTitle ? parsedCSV.slice(1) : parsedCSV;
  if (!headers) throw new Error("CSV is empty");
  const names = headers.map((h) => {
    const name = h.trim().toLowerCase().replace(/\s+/g, "_");
    return Object.hasOwn(headerAliases, name) ? headerAliases[name] : name;
  });
  const allowed = new Set(["apartment_name", "flat_number", "room_type", "allotted_rent", "start_date", "resident_name", "phone", "email"]);
  const unknown = names.filter((name) => !allowed.has(name));
  const required = ["apartment_name", "flat_number", "room_type"];
  const unitOnly = names.length === 3 && required.every((name) => names.includes(name));
  for (const name of unitOnly ? required : [...required, "allotted_rent", "start_date"])
    if (!names.includes(name)) throw new Error(`Missing column: ${Object.entries(headerAliases).find(([, value]) => value === name)?.[0] ?? name}`);
  if (new Set(names).size !== names.length)
    throw new Error("Duplicate column names");
  if (unknown.length) throw new Error(`Unknown column: ${unknown.join(", ")}. Use the CSV template headers.`);
  if (!rows.length) throw new Error("The CSV has no unit rows. Fill in the template before importing.");
  const seen = new Set(existing.map((s) => s.toLowerCase()));
  let lastApartment = "";
  return rows.map(
    (cells, i): ImportPreviewRow => {
      const line = records[i + (hasTitle ? 2 : 1)].line;
      const preview = { line, needsSetup: unitOnly };
      if (cells.length !== names.length) {
        lastApartment = "";
        return { ...preview, error: "Column count does not match the header" };
      }
      const input = Object.fromEntries(names.map((h, j) => [h, cells[j]]));
      if (unitOnly) {
        if (input.apartment_name.trim()) lastApartment = input.apartment_name.trim();
        input.apartment_name = lastApartment;
        input.allotted_rent = defaults.rowRents?.[line] ?? defaults.rent ?? "";
        input.start_date = defaults.startDate ?? "";
      }
      const parsed = importSchema.safeParse(input);
      if (!parsed.success)
        return {
          ...preview, input,
          error: parsed.error.issues
            .map((x) => {
              if (unitOnly && x.path[0] === "allotted_rent") return "Enter a valid monthly rent in whole rupees.";
              if (unitOnly && x.path[0] === "start_date") return "Choose a valid vacancy tracking date from 2000 through today.";
              return `${headers[names.indexOf(String(x.path[0]))]?.trim() || x.path.join(".")}: ${x.message}`;
            })
            .join("; "),
        };
      const key =
        `${parsed.data.apartment_name}/${parsed.data.flat_number}`.toLowerCase();
      if (seen.has(key))
        return { ...preview, input, error: "Duplicate apartment and flat number" };
      seen.add(key);
      return { ...preview, input, row: parsed.data };
    },
  );
}
export function toCSV(rows: (string | number | null)[][]) {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((value) => {
            let s = String(value ?? "");
            if (/^[=+@\-\t\r]/.test(s)) s = "'" + s;
            return '"' + s.replaceAll('"', '""') + '"';
          })
          .join(","),
      )
      .join("\r\n")
  );
}
export function download(
  name: string,
  content: string,
  type = "text/csv;charset=utf-8",
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
