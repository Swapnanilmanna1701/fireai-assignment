import { importSchema, type ImportRow } from "./validation";
export const unitCSVHeaders = ["apartment_name", "room_number", "unit_type", "monthly_rent", "start_date", "resident_name", "phone", "email"];
export const unitCSVTemplate = unitCSVHeaders.join(",") + "\n";
const headerAliases: Record<string, string> = {
  room_number: "flat_number",
  unit_type: "room_type",
  monthly_rent: "allotted_rent",
};
export function parseCSV(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false,
    closed = false;
  source = source.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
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
        if (row.some((v) => v.trim())) rows.push(row);
        row = [];
        if (c === "\r" && source[i + 1] === "\n") i++;
      }
    } else {
      if (closed) throw new Error("Unexpected text after closing quote");
      cell += c;
    }
  }
  if (quoted) throw new Error("Unclosed quote in CSV");
  row.push(cell);
  if (row.some((v) => v.trim())) rows.push(row);
  return rows;
}
export function validateImport(source: string, existing: string[] = []) {
  const [headers, ...rows] = parseCSV(source);
  if (!headers) throw new Error("CSV is empty");
  const names = headers.map((h) => {
    const name = h.trim().toLowerCase().replace(/\s+/g, "_");
    return Object.hasOwn(headerAliases, name) ? headerAliases[name] : name;
  });
  const allowed = new Set(["apartment_name", "flat_number", "room_type", "allotted_rent", "start_date", "resident_name", "phone", "email"]);
  const unknown = names.filter((name) => !allowed.has(name));
  for (const name of [
    "apartment_name",
    "flat_number",
    "room_type",
    "allotted_rent",
    "start_date",
  ])
    if (!names.includes(name)) throw new Error(`Missing column: ${Object.entries(headerAliases).find(([, value]) => value === name)?.[0] ?? name}`);
  if (new Set(names).size !== names.length)
    throw new Error("Duplicate column names");
  if (unknown.length) throw new Error(`Unknown column: ${unknown.join(", ")}. Use the CSV template headers.`);
  if (!rows.length) throw new Error("The CSV has no unit rows. Fill in the template before importing.");
  const seen = new Set(existing.map((s) => s.toLowerCase()));
  return rows.map(
    (cells, i): { line: number; row?: ImportRow; error?: string } => {
      if (cells.length !== names.length)
        return { line: i + 2, error: "Column count does not match the header" };
      const parsed = importSchema.safeParse(
        Object.fromEntries(names.map((h, j) => [h, cells[j]])),
      );
      if (!parsed.success)
        return {
          line: i + 2,
          error: parsed.error.issues
            .map((x) => `${headers[names.indexOf(String(x.path[0]))]?.trim() || x.path.join(".")}: ${x.message}`)
            .join("; "),
        };
      const key =
        `${parsed.data.apartment_name}/${parsed.data.flat_number}`.toLowerCase();
      if (seen.has(key))
        return { line: i + 2, error: "Duplicate apartment and flat number" };
      seen.add(key);
      return { line: i + 2, row: parsed.data };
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
