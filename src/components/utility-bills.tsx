"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Droplets, RefreshCw, Zap } from "lucide-react";
import { startAutoRefresh } from "@/lib/auto-refresh";
import { loadUtilityBills, rpc } from "@/lib/supabase";
import { istToday, monthLabel, monthOf, shiftMonth } from "@/lib/rules";
import { pastDate } from "@/lib/validation";
import { electricityAmount, electricityRateSchema, utilityBillSchema, utilityMonthSchema, utilityRows, utilityRupees } from "@/lib/utilities";
import type { Data, Unit, UtilityBill, UtilityKind } from "@/lib/types";
import { Button } from "./ui/button";
import { PaginatedList } from "./ui/paginated-list";
import { Dialog } from "./ui/dialog";
import { Field, Form } from "./forms";
import { UtilityImport } from "./utility-import";

type BillAction = { action: "edit"; unit: Unit; kind: UtilityKind; month: string; bill?: UtilityBill }
  | { action: "pay" | "reverse"; bill: UtilityBill } | { action: "rate" } | { action: "import"; kind: UtilityKind };

export function UtilityBills({ data, loaded, onWorkspaceRefresh, initialMonth, initialApartmentId }: { data: Data; loaded: boolean; onWorkspaceRefresh: () => Promise<void>; initialMonth?: string; initialApartmentId?: string }) {
  const [month, setMonth] = useState(initialMonth ?? shiftMonth(monthOf(istToday()), -1));
  const [apartmentId, setApartmentId] = useState(initialApartmentId ?? "");
  const [kind, setKind] = useState<UtilityKind>("electricity");
  const [stored, setStored] = useState<UtilityBill[]>([]);
  const [loadedMonth, setLoadedMonth] = useState("");
  const [error, setError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [modal, setModal] = useState<BillAction | null>(null);
  const [notice, setNotice] = useState("");
  const revision = useRef(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const refresh = useCallback(async () => {
    const request = ++revision.current;
    setSyncing(true);
    try {
      const bills = await loadUtilityBills(month);
      if (request === revision.current) { setStored(bills); setLoadedMonth(month); setError(""); }
    } catch (error) {
      if (request === revision.current) setError(error instanceof Error ? error.message : "Could not load utility bills. Refresh to retry.");
    } finally { if (request === revision.current) setSyncing(false); }
  }, [month]);
  useEffect(() => {
    void refresh();
    const stop = startAutoRefresh(refresh);
    return () => { revision.current++; stop(); };
  }, [refresh]);
  const ready = loaded && loadedMonth === month;
  const bills = loadedMonth === month ? stored : [];
  const defaultRate = data.settings[0]?.electricity_rate;
  async function saved() {
    setModal(null);
    setNotice("Saved successfully.");
    await Promise.all([refresh(), onWorkspaceRefresh()]);
  }
  const tabs = ["electricity", "water"] as const;
  return <section aria-label="Utility bills">
    <div className="units-manager-filters">
      <Field label="Utility usage month"><input type="month" min="2000-01" max={istToday().slice(0, 7)} value={month.slice(0, 7)} onChange={(event) => {
        const next = event.target.value + "-01";
        if (utilityMonthSchema.safeParse(next).success) { setMonth(next); setNotice(""); }
      }} /></Field>
      <Field label="Utility apartment"><select value={apartmentId} onChange={(event) => setApartmentId(event.target.value)}>
        <option value="">All apartments</option>
        {data.apartments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></Field>
      <Button variant="secondary" disabled={syncing} onClick={refresh}><RefreshCw size={16} className={syncing ? "spin" : ""} />Refresh bills</Button>
    </div>
    <p>Electricity and water used in {monthLabel(month)} are collected with the base rent for {monthLabel(shiftMonth(month, 1))}.</p>
    <div className="rent-tabs" role="tablist" aria-label="Utility type">
      {tabs.map((tab, index) => {
        const Icon = tab === "electricity" ? Zap : Droplets;
        return <button key={tab} type="button" role="tab" id={`utility-tab-${tab}`} aria-controls="utility-panel" aria-selected={kind === tab}
          tabIndex={kind === tab ? 0 : -1} ref={(element) => { tabRefs.current[index] = element; }} onClick={() => setKind(tab)}
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : 1 - index;
            setKind(tabs[next]); tabRefs.current[next]?.focus();
          }}><Icon size={18} />{tab === "electricity" ? "Electricity" : "Water"}</button>;
      })}
    </div>
    <div id="utility-panel" role="tabpanel" aria-labelledby={`utility-tab-${kind}`} tabIndex={0}>
      <p className="rent-sync" role="status">{syncing ? "Syncing utility bills…" : error ? "Sync paused. Refresh to retry; previously loaded bills may be out of date." : "Bills sync automatically every 30 seconds while online."}</p>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {kind === "electricity" && <div className="panel section-heading tenants-heading">
        <div><h2>Electricity rate</h2><p>{defaultRate == null ? "No default rate set. Enter your applicable rate before saving an electricity bill." : `Default: ${utilityRupees(defaultRate)} per unit (kWh)`}</p>
          <p>Amount = consumed units × rate. Enter this month’s consumption, not the meter’s cumulative reading. Saved bills retain their own rate; fixed charges and taxes are not added automatically.</p></div>
        <div className="unit-table-actions"><Button variant="secondary" disabled={!ready || !!error} onClick={() => setModal({ action: "rate" })}>Set default rate</Button>
          <Button variant="secondary" disabled={!ready || !!error} onClick={() => { setNotice(""); setModal({ action: "import", kind }); }}>Import electricity CSV</Button></div>
      </div>}
      {kind === "water" && <div className="panel section-heading tenants-heading">
        <div><h2>Water bills</h2><p>Import water charges for the selected usage month using Apartment Name, Unit Number, and Water Bill(Rs).</p></div>
        <Button variant="secondary" disabled={!ready || !!error} onClick={() => { setNotice(""); setModal({ action: "import", kind }); }}>Import water CSV</Button>
      </div>}
      {!ready ? <p role="status">Utility records have not loaded for this month.</p>
        : <UtilityTable data={data} bills={bills} month={month} kind={kind} apartmentId={apartmentId} disabled={!!error}
          onAction={(action) => { setNotice(""); setModal(action); }} />}
    </div>
    <Dialog open={!!modal} onClose={() => setModal(null)} title={modal?.action === "import" ? `Import ${modal.kind} bills` : modal?.action === "rate" ? "Default electricity rate" : modal?.action === "edit" ? `${modal.kind === "electricity" ? "Electricity" : "Water"} bill · Flat ${modal.unit.flat_number}` : modal?.action === "reverse" ? "Reverse utility payment" : "Record utility payment"}>
      {modal?.action === "import" && <UtilityImport key={modal.kind} kind={modal.kind} data={data} bills={bills} month={month} ready={ready && !error}
        onMonthChange={setMonth} onImported={async () => { await Promise.all([refresh(), onWorkspaceRefresh()]); }} onClose={() => setModal(null)} />}
      {modal?.action === "rate" && <Form label="Save default rate" onSubmit={async (form) => {
        const rate = electricityRateSchema.safeParse(form.get("rate"));
        if (!rate.success) throw new Error(rate.error.issues[0].message);
        await rpc("save_electricity_rate", { p_rate: rate.data });
        setModal(null); setNotice("Default rate saved. Existing bills have not changed.");
        await onWorkspaceRefresh();
      }}>
        <Field label="Rate (₹ per unit / kWh)" hint="Use the applicable rate from your electricity bill or provider. It becomes the default for new bills; you can adjust it per bill.">
          <input name="rate" type="number" min="0.01" max="10000" step="0.01" required defaultValue={defaultRate ?? ""} />
        </Field>
      </Form>}
      {modal?.action === "edit" && <UtilityBillForm key={`${modal.unit.id}/${modal.kind}/${modal.month}`} action={modal} defaultRate={defaultRate} onSaved={saved} />}
      {(modal?.action === "pay" || modal?.action === "reverse") && <UtilityPaymentForm action={modal} data={data} onSaved={saved} />}
    </Dialog>
  </section>;
}

export function UtilityPaymentForm({ action, data, onSaved }: { action: Extract<BillAction, { action: "pay" | "reverse" }>; data: Data; onSaved: () => Promise<void> }) {
  return <Form label={action.action === "pay" ? "Confirm full payment" : "Reverse payment"} onSubmit={async (form) => {
        if (action.action === "pay") {
          const date = pastDate.safeParse(form.get("paid_on"));
          if (!date.success) throw new Error(date.error.issues[0].message);
        }
        await rpc("set_utility_payment", { p_bill: action.bill.id, p_version: action.bill.version,
          p_paid_on: action.action === "pay" ? form.get("paid_on") : null,
          p_mode: action.action === "pay" ? form.get("mode") : null, p_note: form.get("note") || "" });
        await onSaved();
      }}>
        <p>{action.bill.kind === "electricity" ? "Electricity" : "Water"} · {monthLabel(action.bill.month)} · {utilityRupees(action.bill.amount)}</p>
        <p>Usage month: {monthLabel(action.bill.month)} · Included in {monthLabel(shiftMonth(action.bill.month, 1))} rent total.</p>
        <p>{data.apartments.find((apartment) => apartment.id === data.units.find((unit) => unit.id === action.bill.unit_id)?.apartment_id)?.name} · Flat {data.units.find((unit) => unit.id === action.bill.unit_id)?.flat_number}</p>
        {action.action === "pay" ? <>
          <p className="muted">Record payment only after collecting the full amount for this bill.</p>
          <Field label="Payment date"><input name="paid_on" type="date" min="2000-01-01" max={istToday()} defaultValue={istToday()} required /></Field>
          <Field label="Payment mode"><select name="mode"><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option></select></Field>
        </> : <p className="muted">This returns the bill to Due. The original payment and correction remain in change history.</p>}
        <Field label={action.action === "reverse" ? "Reason for reversal" : "Payment note (optional)"}><textarea name="note" required={action.action === "reverse"} maxLength={1000} /></Field>
      </Form>;
}

export function UtilityTable({ data, bills, month, kind, apartmentId, disabled, onAction }: {
  data: Data; bills: UtilityBill[]; month: string; kind: UtilityKind; apartmentId: string; disabled: boolean; onAction: (action: BillAction) => void;
}) {
  const rows = utilityRows(data, bills, month, kind, apartmentId);
  const billed = rows.reduce((sum, row) => sum + Math.round((row.bill?.amount ?? 0) * 100), 0);
  const paid = rows.reduce((sum, row) => sum + (row.bill?.paid_on ? Math.round(row.bill.amount * 100) : 0), 0);
  return <>
    <dl className="rent-summary">
      <div><dt>Billed</dt><dd>{utilityRupees(billed / 100)}</dd></div>
      <div><dt>Collected</dt><dd>{utilityRupees(paid / 100)}</dd></div>
      <div><dt>Due</dt><dd>{utilityRupees((billed - paid) / 100)}</dd></div>
    </dl>
    <div className="panel">
      <div className="section-heading"><div><h2>{monthLabel(month)}</h2><p>{rows.filter((row) => !row.bill).length} flats without a bill. Totals include recorded {kind} bills only.</p></div></div>
      {!rows.length ? <p>No flats in this selection. Add flats in Units or choose another apartment.</p>
        : <PaginatedList key={JSON.stringify([month, kind, apartmentId])} items={rows} label={`${kind} bills`}>{(pageRows) => <div className="table-scroll units-table" tabIndex={0} role="region" aria-label={`${kind === "electricity" ? "Electricity" : "Water"} bills table`}>
          <table>
            <caption className="sr-only">{kind} bills for {monthLabel(month)}</caption>
            <thead><tr><th scope="col">Apartment name</th><th scope="col">Flat number</th>
              {kind === "electricity" && <><th scope="col">Meter reading — consumed units (kWh)</th><th scope="col">Rate (₹/unit)</th></>}
              <th scope="col">{kind === "electricity" ? "Calculated amount" : "Water bill"}</th><th scope="col">Status</th><th scope="col">Manage</th></tr></thead>
            <tbody>{pageRows.map(({ unit, apartment, bill }) => <tr key={unit.id}>
              <td>{apartment?.name ?? "Apartment unavailable"}</td><th scope="row">{unit.flat_number}</th>
              {kind === "electricity" && <><td>{bill?.consumed_units ?? "—"}</td><td>{bill?.unit_rate == null ? "—" : utilityRupees(bill.unit_rate)}</td></>}
              <td>{bill ? utilityRupees(bill.amount) : "—"}</td>
              <td><span className={`badge ${bill?.paid_on || bill?.amount === 0 ? "paid" : "pending"}`}>{!bill ? "Not entered" : bill.paid_on ? "Paid" : bill.amount === 0 ? "No charge" : "Due"}</span>
                {bill?.paid_on && <small className="utility-payment-date">{bill.paid_on} · {bill.payment_mode?.toUpperCase()}</small>}</td>
              <td><div className="unit-table-actions">
                {!bill?.paid_on && <Button disabled={disabled} variant="secondary" onClick={() => onAction({ action: "edit", unit, bill, kind, month })}>{bill ? "Edit bill" : "Add bill"}</Button>}
                {bill && bill.amount > 0 && <Button disabled={disabled} variant={bill.paid_on ? "ghost" : "primary"} onClick={() => onAction({ action: bill.paid_on ? "reverse" : "pay", bill })}>{bill.paid_on ? "Reverse payment" : "Record payment"}</Button>}
              </div></td>
            </tr>)}</tbody>
          </table>
        </div>}</PaginatedList>}
    </div>
  </>;
}

function UtilityBillForm({ action, defaultRate, onSaved }: { action: Extract<BillAction, { action: "edit" }>; defaultRate?: number | null; onSaved: () => Promise<void> }) {
  const { unit, kind, month, bill } = action;
  const [units, setUnits] = useState(String(bill?.consumed_units ?? ""));
  const [rate, setRate] = useState(String(bill?.unit_rate ?? defaultRate ?? ""));
  const [amount, setAmount] = useState(String(bill?.amount ?? ""));
  const parsed = utilityBillSchema.safeParse(kind === "electricity" ? { kind, month, consumed_units: units, unit_rate: rate } : { kind, month, amount });
  return <Form label="Save bill" onSubmit={async () => {
    if (!parsed.success) throw new Error(parsed.error.issues.map((issue) => issue.message).join("; "));
    const values = parsed.data;
    await rpc("save_utility_bill", { p_unit: unit.id, p_kind: kind, p_month: month, p_version: bill?.version ?? 0,
      p_units: values.kind === "electricity" ? values.consumed_units : null,
      p_rate: values.kind === "electricity" ? values.unit_rate : null,
      p_amount: values.kind === "water" ? values.amount : null });
    await onSaved();
  }}>
    <p>{monthLabel(month)} · Flat {unit.flat_number}</p>
    {kind === "electricity" ? <>
      <Field label="Consumed electricity units (kWh)" hint="Enter units consumed during this billing month, not the cumulative meter reading.">
        <input type="number" min="0" max="10000000" step="0.01" required value={units} onChange={(event) => setUnits(event.target.value)} />
      </Field>
      <Field label="Rate (₹ per unit / kWh)"><input type="number" min="0.01" max="10000" step="0.01" required value={rate} onChange={(event) => setRate(event.target.value)} /></Field>
      <p role="status">Calculated amount: {parsed.success && parsed.data.kind === "electricity" ? utilityRupees(electricityAmount(parsed.data.consumed_units, parsed.data.unit_rate)) : "Enter valid units and rate"}</p>
    </> : <Field label="Water bill amount (₹)"><input type="number" min="0" max="10000000" step="0.01" required value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>}
  </Form>;
}
