import { importSchema, tenantImportSchema, tenantSheetSchema, type ImportRow } from "./validation";
import type { Data } from "./types";
import { unitOccupancy } from "./rules";
export const tenantCSVHeaders = ["Name", "Apartment Name", "Flat number", "Phone number (+91)", "Date of Join", "Email(Optional)"];
export const tenantCSVTemplate = "Tenets\n" + tenantCSVHeaders.join(",") + "\n";
const legacyTenantHeaders = ["Name", "Apartment Name", "Flat number", "Rent", "Flat Type"];
export const unitCSVHeaders = ["Apartment Name", "Unit Number", "Type", "No. Of Residants", "Base Rent"];
export const unitCSVTemplate = "Units\n" + unitCSVHeaders.join(",") + "\n";
const headerAliases: Record<string, string> = {
  unit_number: "flat_number",
  type: "room_type",
  room_number: "flat_number",
  unit_type: "room_type",
  monthly_rent: "allotted_rent",
  base_rent: "allotted_rent",
  "no._of_residants": "resident_count",
  "no._of_residents": "resident_count",
};
export function csvRecords(source: string): { cells: string[]; line: number }[] {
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
  const allRecords = csvRecords(source);
  const title = allRecords[0]?.cells;
  const hasTitle = title && ["Tenets", "Tenants", "Table 1"].includes(title[0].trim()) && title.slice(1).every((cell) => !cell.trim());
  const [header, ...records] = hasTitle ? allRecords.slice(1) : allRecords;
  if (!header) throw new Error("CSV is empty");
  const names = header.cells.map((cell) => cell.trim().toLowerCase());
  const sheet = names.length === tenantCSVHeaders.length && tenantCSVHeaders.every((name) => names.includes(name.toLowerCase()));
  const legacy = names.length === legacyTenantHeaders.length && legacyTenantHeaders.every((name) => names.includes(name.toLowerCase()));
  if ((!sheet && !legacy) || new Set(names).size !== names.length)
    throw new Error(`Use exactly these columns: ${tenantCSVHeaders.join(", ")}`);
  if (!records.length) throw new Error("The CSV has no tenant rows. Fill in the template before importing.");
  if (records.length > 500) throw new Error("Import at most 500 rows at a time");
  const seen = new Set<string>();
  return records.map(({ cells, line }) => {
    if (cells.length !== names.length) return { line, error: "Column count does not match the header" };
    const input = Object.fromEntries(names.map((name, i) => [name, cells[i]]));
    const apartment = data.apartments.find((item) => item.name.trim().toLowerCase() === input["apartment name"].trim().toLowerCase());
    const unit = data.units.find((item) => item.apartment_id === apartment?.id && item.flat_number.trim().toLowerCase() === input["flat number"].trim().toLowerCase());
    const current = unit ? unitOccupancy(unit, data) : undefined;
    if (sheet && !unit) return { line, error: "Flat not found. Add or import it in Units first; its rent and type are required." };
    let joined = sheet ? input["date of join"].trim() : "";
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(joined)) {
      const [day, month, year] = joined.split("/");
      joined = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    }
    const parsed = (sheet ? tenantSheetSchema : tenantImportSchema).safeParse({
      resident_name: input.name, apartment_name: input["apartment name"],
      flat_number: input["flat number"], allotted_rent: sheet ? unit!.allotted_rent : input.rent,
      room_type: sheet ? unit!.unit_type : input["flat type"], start_date: joined || (sheet ? current?.tenancy?.start_date : undefined) || startDate,
      ...(sheet ? { phone: input["phone number (+91)"], email: input["email(optional)"] } : {}),
    });
    if (!parsed.success) return { line, error: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ") };
    const row = parsed.data;
    const key = JSON.stringify([row.apartment_name.toLowerCase(), row.flat_number.toLowerCase()]);
    if (seen.has(key)) return { line, error: "Duplicate apartment and flat number in this CSV" };
    seen.add(key);
    if (unit) {
      if (!unit.active) return { line, error: "This flat is inactive" };
      if (current?.occupied) {
        if (!sheet || current.resident?.full_name.trim().toLowerCase() !== row.resident_name.toLowerCase())
          return { line, error: "This flat is already occupied. Move out its resident in Units before importing a replacement." };
        if (row.start_date !== current.tenancy?.start_date)
          return { line, error: "Date of Join differs from the existing tenancy. Use Edit move-in date in Tenants to change it safely, then import again." };
        return { line, row: { ...row, unit_id: unit.id, expected_tenancy_id: current.tenancy.id }, sync: true, action: "Update contacts" };
      }
      if (unit.unit_type.replace(/\s/g, "").toLowerCase() !== row.room_type.replace(/\s/g, "").toLowerCase())
        return { line, error: "Flat Type does not match the existing unit" };
      const vacancy = data.vacancies.find((item) => item.unit_id === unit.id && !item.end_date);
      if (!vacancy || row.start_date < vacancy.start_date)
        return { line, error: "Move-in must be on or after this flat's vacancy start" };
    }
    return { line, row: { ...row, ...(sheet ? { unit_id: unit!.id, expected_tenancy_id: null } : {}) }, sync: sheet, action: "Move in" };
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
  const hasTitle = ["Table 1", "Units"].includes(parsedCSV[0]?.[0]?.trim()) && parsedCSV[0].slice(1).every((cell) => !cell.trim());
  const [headers, ...rows] = hasTitle ? parsedCSV.slice(1) : parsedCSV;
  if (!headers) throw new Error("CSV is empty");
  const names = headers.map((h) => {
    const name = h.trim().toLowerCase().replace(/\s+/g, "_");
    return Object.hasOwn(headerAliases, name) ? headerAliases[name] : name;
  });
  const allowed = new Set(["apartment_name", "flat_number", "room_type", "allotted_rent", "start_date", "resident_name", "phone", "email", "resident_count"]);
  const unknown = names.filter((name) => !allowed.has(name));
  const required = ["apartment_name", "flat_number", "room_type"];
  const unitOnly = names.length === 3 && required.every((name) => names.includes(name));
  const unitSheet = names.length === 5 && [...required, "resident_count", "allotted_rent"].every((name) => names.includes(name));
  const needsSetup = unitOnly || unitSheet;
  for (const name of needsSetup ? required : [...required, "allotted_rent", "start_date"])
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
      const preview = { line, needsSetup };
      if (cells.length !== names.length) {
        lastApartment = "";
        return { ...preview, error: "Column count does not match the header" };
      }
      const input = Object.fromEntries(names.map((h, j) => [h, cells[j]]));
      if (needsSetup) {
        if (input.apartment_name.trim()) lastApartment = input.apartment_name.trim();
        input.apartment_name = lastApartment;
        if (unitOnly) input.allotted_rent = defaults.rowRents?.[line] ?? defaults.rent ?? "";
        input.start_date = defaults.startDate ?? "";
      }
      const parsed = importSchema.safeParse(input);
      if (!parsed.success)
        return {
          ...preview, input,
          error: parsed.error.issues
            .map((x) => {
              if (unitOnly && x.path[0] === "allotted_rent") return "Enter a valid monthly rent in whole rupees.";
              if (needsSetup && x.path[0] === "start_date") return "Choose a valid vacancy tracking date from 2000 through today.";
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
