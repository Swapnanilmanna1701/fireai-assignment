"use client";
import { useMemo, useRef, useState } from "react";
import { download, tenantCSVTemplate, validateTenantImport } from "@/lib/csv";
import { istToday, rupees } from "@/lib/rules";
import { rpc } from "@/lib/supabase";
import type { Data } from "@/lib/types";
import { Button } from "./ui/button";
import { Field } from "./forms";

export function TenantImport({ data, onImported, onClose }: {
  data: Data;
  onImported: () => Promise<void>;
  onClose: () => void;
}) {
  const [source, setSource] = useState<string | null>(null);
  const [startDate, setStartDate] = useState(istToday());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [report, setReport] = useState<{ line: number; ok: boolean; error?: string }[] | null>(null);
  const preview = useMemo(() => {
    try { return { rows: source === null ? [] : validateTenantImport(source, data, startDate), error: "" }; }
    catch (error) { return { rows: [], error: (error as Error).message }; }
  }, [source, data, startDate]);
  const valid = preview.rows.filter((row) => row.row);
  async function read(file?: File) {
    if (!file || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setSource(null);
    setReport(null);
    setError("");
    try {
      if (!file.name.toLowerCase().endsWith(".csv")) throw new Error("Choose a .csv file.");
      if (file.size > 2_000_000) throw new Error("Use a CSV smaller than 2 MB");
      setSource(await file.text());
    } catch (error) { setError((error as Error).message); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <div className="form">
    <p>Use exactly: Name, Apartment Name, Flat number, Rent, Flat Type. Rent is monthly, in whole rupees. Enter an apartment on every row.</p>
    <p className="muted">Imports mark vacant flats occupied and create missing apartments and flats. Occupied flats are never replaced. Phone and email stay blank.</p>
    <Button variant="secondary" onClick={() => download("tenants-template.csv", tenantCSVTemplate)}>Download tenants template</Button>
    <label className="upload"><strong>Choose tenants CSV</strong><span>CSV up to 2 MB · Maximum 500 rows</span>
      <input type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => void read(event.target.files?.[0])} />
    </label>
    {!report && <Field label="Move-in date for these tenants" hint="Applies to every row. Rent is generated from this month, including earlier months if you select a past date. Import separate files for different move-in dates.">
      <input type="date" min="2000-01-01" max={istToday()} required disabled={busy} value={startDate} onChange={(event) => setStartDate(event.target.value)} />
    </Field>}
    {!report && preview.rows.length > 0 && <>
      <p>{valid.length} ready · {preview.rows.length - valid.length} need attention</p>
      <div className="import-preview">{preview.rows.map((item) => <div key={item.line} className={item.error ? "import-error" : ""}>
        <span>Line {item.line}</span>
        {item.row && <><strong>{item.row.resident_name} · {item.row.apartment_name} · {item.row.flat_number} · {item.row.room_type}</strong><span>{rupees(item.row.allotted_rent)}</span></>}
        {item.error && <p className="error">{item.error}</p>}
      </div>)}</div>
    </>}
    {report && <div role="status"><p>{report.filter((item) => item.ok).length} tenants imported · {report.filter((item) => !item.ok).length} failed</p>
      {report.filter((item) => !item.ok).map((item) => <p className="error" key={item.line}>Line {item.line}: {item.error}</p>)}
      <p>Failed rows were not saved. Correct them and choose the file again; existing residents will be protected from duplicate imports.</p>
    </div>}
    {(error || (!report && preview.error)) && <p className="error" role="alert">{error || preview.error}</p>}
    {!report ? <Button disabled={busy || !valid.length} onClick={async () => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      setError("");
      try {
        const result: { row: number; ok: boolean; error?: string }[] = await rpc("import_tenants", { p_rows: valid.map((item) => item.row) });
        setReport(result.map((item) => ({ ...item, line: valid[item.row - 1].line })));
        await onImported();
      } catch (error) { setError((error as Error).message); }
      finally { inFlight.current = false; setBusy(false); }
    }}>{busy ? "Importing…" : `Import ${valid.length} valid tenants`}</Button>
      : <Button disabled={busy} onClick={onClose}>Done</Button>}
  </div>;
}
