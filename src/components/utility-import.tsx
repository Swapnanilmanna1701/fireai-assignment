"use client";
import { useMemo, useRef, useState } from "react";
import { download } from "@/lib/csv";
import { utilityCSVTemplates, saveUtilityImport, validateUtilityImport } from "@/lib/utility-import";
import { istToday, monthLabel, shiftMonth } from "@/lib/rules";
import { utilityMonthSchema, utilityRupees } from "@/lib/utilities";
import type { Data, UtilityBill, UtilityKind } from "@/lib/types";
import { Button } from "./ui/button";
import { Field } from "./forms";

export function UtilityImport({ kind, data, bills, month, ready, onMonthChange, onImported, onClose }: {
  kind: UtilityKind; data: Data; bills: UtilityBill[]; month: string; ready: boolean;
  onMonthChange: (month: string) => void; onImported: () => Promise<void>; onClose: () => void;
}) {
  const [source, setSource] = useState<string | null>(null);
  const [rate, setRate] = useState(String(data.settings[0]?.electricity_rate ?? ""));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [report, setReport] = useState<Awaited<ReturnType<typeof saveUtilityImport>> | null>(null);
  const preview = useMemo(() => {
    try { return { rows: source === null ? [] : validateUtilityImport(source, data, bills, month, kind, rate), error: "" }; }
    catch (error) { return { rows: [], error: error instanceof Error ? error.message : "Could not read this CSV" }; }
  }, [source, data, bills, month, kind, rate]);
  const valid = preview.rows.flatMap((item) => item.row ? [item.row] : []);
  async function read(file?: File) {
    if (!file || inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(""); setSource(null); setReport(null);
    try {
      if (!file.name.toLowerCase().endsWith(".csv")) throw new Error("Choose a .csv file.");
      if (file.size > 2_000_000) throw new Error("Use a CSV smaller than 2 MB");
      setSource(await file.text());
    } catch (error) { setError(error instanceof Error ? error.message : "Could not read this file"); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <div className="form">
    {kind === "electricity" ? <>
      <p>Use Apartment Name, Flat Number, Meter Readings. A title such as Electricity bill(Nov) is optional. Confirm the billing year below.</p>
      <p>Meter Readings means consumed units (kWh) for this month. Amount = units × rate. Each flat must already exist in Units.</p>
    </> : <p>Use Apartment Name, Unit Number, Water Bill(Rs). Enter the water charge in rupees. Each flat must already exist in Units. This CSV has no month column, so select the usage month below.</p>}
    <p>Imports add or update unpaid {kind} bills for the selected usage month. Paid bills and duplicate rows are blocked. These charges are collected with the following month’s base rent; importing a bill does not record a payment.</p>
    <Button variant="secondary" onClick={() => download(`${kind}-template.csv`, utilityCSVTemplates[kind])}>Download {kind} template</Button>
    <label className="upload"><strong>Choose {kind} CSV</strong><span>CSV up to 2 MB · Maximum 500 rows · All apartments in the file</span>
      <input type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => void read(event.target.files?.[0])} />
    </label>
    {!report && <fieldset disabled={busy}>
      <Field label="Import usage month" hint="Match the sheet's month and confirm the year. Charges appear in the following month's rent total.">
        <input type="month" min="2000-01" max={istToday().slice(0, 7)} value={month.slice(0, 7)} onChange={(event) => {
          const next = event.target.value + "-01";
          if (utilityMonthSchema.safeParse(next).success) onMonthChange(next);
        }} />
      </Field>
      {kind === "electricity" && <Field label="Import electricity rate (₹ per unit)" hint="Use your applicable rate. This rate applies to every imported row, including updates to unpaid bills. Saved default rate is unchanged.">
        <input type="number" min="0.01" max="10000" step="0.01" required value={rate} onChange={(event) => setRate(event.target.value)} />
      </Field>}
    </fieldset>}
    {!ready && <p role="status">Waiting for bills for this month. Refresh bills if needed before importing.</p>}
    {!report && preview.rows.length > 0 && <>
      <p>{valid.length} ready · {preview.rows.length - valid.length} need attention · {monthLabel(month)}</p>
      <p>Ready total: {utilityRupees(valid.reduce((sum, row) => sum + Math.round(row.amount * 100), 0) / 100)}</p>
      <div className="import-preview">{preview.rows.map((item) => <div key={item.line} className={item.error ? "import-error" : ""}>
        <span>Line {item.line}</span>
        {item.row && <><strong>{item.row.apartment} · {item.row.flat}</strong>
          <span>{item.row.rate !== null && <>{item.row.consumedUnits} kWh × {utilityRupees(item.row.rate)} = </>}{utilityRupees(item.row.amount)}</span>
          <span>{item.row.previousAmount === undefined ? "New bill" : `Update unpaid bill (previously ${utilityRupees(item.row.previousAmount)})`}</span></>}
        {item.error && <p className="error">{item.error}</p>}
      </div>)}</div>
    </>}
    {report && <div role="status"><p>{report.filter((item) => item.ok).length} {kind} bills saved · {report.filter((item) => !item.ok).length} need attention</p>
      {report.filter((item) => !item.ok).map((item) => <p className="error" key={item.line}>Line {item.line}: {item.error}</p>)}
      <p>Correct any rejected rows and upload again. Review {monthLabel(shiftMonth(month, 1))} in Rent to see base rent, electricity, water, and the balance due.</p>
    </div>}
    {(error || (!report && preview.error)) && <p role="alert" className="error">{error || preview.error}</p>}
    {!report ? <Button disabled={busy || !ready || !valid.length} onClick={async () => {
      if (inFlight.current) return;
      inFlight.current = true; setBusy(true); setError("");
      try {
        const skipped = preview.rows.filter((item) => item.error).map((item) => ({ line: item.line, ok: false, error: item.error }));
        setReport([...skipped, ...await saveUtilityImport(valid)].sort((a, b) => a.line - b.line));
        await onImported();
      } catch (error) { setError(error instanceof Error ? error.message : "Could not refresh saved bills. Refresh records to retry."); }
      finally { inFlight.current = false; setBusy(false); }
    }}>{busy ? `Importing ${kind} bills…` : `Import ${valid.length} valid ${kind} bills`}</Button>
      : <Button disabled={busy} onClick={onClose}>Done</Button>}
  </div>;
}
