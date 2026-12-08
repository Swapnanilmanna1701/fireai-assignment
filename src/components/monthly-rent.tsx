"use client";
import { useRef, useState } from "react";
import { CircleCheck, Clock3 } from "lucide-react";
import { monthlyBillRows, monthlyTotals, monthLabel, paidFor, rupees } from "@/lib/rules";
import type { Data, RentRecord, UtilityBill } from "@/lib/types";
import { Button } from "./ui/button";
import { totalBillDueDate } from "@/lib/tenant-reminders";

export function MonthlyRent({ data, month, apartmentId, loaded, syncStatus, onPayment, onUtilityPayment, onUtilities }: {
  data: Data; month: string; apartmentId: string; loaded: boolean; syncStatus: string;
  onPayment: (record: RentRecord) => void;
  onUtilityPayment: (bill: UtilityBill) => void;
  onUtilities: () => void;
}) {
  const [selected, setSelected] = useState<"Paid" | "Due">("Due");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const rows = monthlyBillRows(data, month, apartmentId);
  const totals = monthlyTotals(data, month, apartmentId);
  const paid = rows.filter((row) => row.complete && row.due === 0);
  const due = rows.filter((row) => !row.complete || row.due > 0);
  const visible = selected === "Paid" ? paid : due;
  const tabs = ["Paid", "Due"] as const;
  return <section className="monthly-rent" aria-label="Monthly rent">
    <p className="rent-sync" role="status">{syncStatus}</p>
    {loaded && <>
      {data.utility_bills_error && <p className="error" role="alert">{data.utility_bills_error} Combined totals are unavailable until utility records load.</p>}
      <dl className="rent-summary">
        <div><dt>{totals.incomplete ? "Recorded charges so far" : "Total monthly bill"}</dt><dd>{totals.available ? rupees(totals.expected) : "Unavailable"}</dd></div>
        <div><dt>Collected</dt><dd>{totals.available ? rupees(totals.collected) : "Unavailable"}</dd></div>
        <div><dt>Still due</dt><dd>{totals.available ? rupees(totals.due) : "Unavailable"}</dd></div>
      </dl>
      <div className="panel rent-panel">
        <div className="section-heading"><div><h2>{monthLabel(month)}</h2><p>Each flat’s monthly bill = base rent + electricity + water. Recorded payments are deducted once.</p><p>Total bill due: {totalBillDueDate(month)} · Reminders begin the following day.</p></div></div>
        <div className="rent-tabs" role="tablist" aria-label="Rent payment status">
          {tabs.map((tab, index) => {
            const Icon = tab === "Paid" ? CircleCheck : Clock3;
            return <button key={tab} ref={(element) => { tabRefs.current[index] = element; }} type="button" role="tab"
              id={`rent-tab-${tab}`} aria-controls="rent-status-panel" aria-selected={selected === tab}
              aria-label={`${tab} ${tab === "Paid" ? paid.length : due.length}`} tabIndex={selected === tab ? 0 : -1} onClick={() => setSelected(tab)}
              onKeyDown={(event) => {
                if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : 1 - index;
                setSelected(tabs[next]); tabRefs.current[next]?.focus();
              }}><Icon size={18} />{tab}<span>{tab === "Paid" ? paid.length : due.length}</span></button>;
          })}
        </div>
        <div id="rent-status-panel" role="tabpanel" aria-labelledby={`rent-tab-${selected}`} tabIndex={0}>
          <p className="rent-list-note">One row per flat. Missing electricity or water bills stay in Due until entered; enter a zero bill when there is no charge. Rent records retain their original residents.</p>
          {visible.length ? <ul className="rent-list">{visible.map((row) => <li className="rent-row" key={row.unit.id}>
            <div className="rent-resident">
              <h3>{row.apartment?.name || "Apartment unavailable"} · Flat {row.unit.flat_number}</h3>
              <p>{row.residents.length ? [...new Set(row.residents.map((item) => item.resident?.full_name || "Resident unavailable"))].join(" / ") : "No rent recorded for this flat this month"}</p>
              <small>{row.unit.unit_type}</small>
              <span className={`badge ${row.complete && row.due === 0 ? "paid" : "pending"}`}>{!row.complete ? "Awaiting utility bills" : row.due > 0 ? "Due" : "Paid"}</span>
              {row.paid > 0 && row.due > 0 && <small>Part-paid</small>}
            </div>
            <dl className="rent-amounts monthly-bill-amounts">
              <div><dt>Base rent</dt><dd>{rupees(row.baseRent)}</dd></div>
              <div><dt>Electricity</dt><dd>{data.utility_bills_error ? "Unavailable" : row.electricity ? rupees(row.electricityAmount) : "Not entered"}</dd></div>
              <div><dt>Water</dt><dd>{data.utility_bills_error ? "Unavailable" : row.water ? rupees(row.waterAmount) : "Not entered"}</dd></div>
              <div><dt>{row.complete ? "Final monthly bill" : "Subtotal so far"}</dt><dd>{totals.available ? rupees(row.expected) : "Unavailable"}</dd></div>
              <div><dt>Paid</dt><dd>{totals.available ? rupees(row.paid) : "Unavailable"}</dd></div>
              <div><dt>Balance due</dt><dd>{totals.available ? rupees(row.due) : "Unavailable"}</dd></div>
            </dl>
            <div className="rent-action">
              {row.residents.filter(({ record }) => paidFor(record.id, data.payments) < record.amount_due).map(({ record, resident }) => <div key={record.id}>
                <small>{resident?.full_name || "Resident"} · Base rent payment</small>
                <Button onClick={() => onPayment(record)}>Record rent payment</Button>
              </div>)}
              {[row.electricity, row.water].filter((bill): bill is UtilityBill => !!bill && !bill.paid_on && bill.amount > 0).map((bill) => <Button key={bill.id} disabled={!totals.available} variant="secondary" onClick={() => onUtilityPayment(bill)}>Record {bill.kind} payment</Button>)}
              {!row.complete && <Button variant="ghost" onClick={onUtilities}>Enter utility bills</Button>}
            </div>
          </li>)}</ul> : <div className="empty-state compact">
            <h3>{!rows.length ? "No bills for this month" : selected === "Due" ? "All monthly bills are settled" : "No fully paid monthly bills yet"}</h3>
            <p>{!rows.length ? "Choose another month or apartment, or enter this month’s charges." : "A flat appears in Paid when both utility bills are entered and its full monthly balance is settled."}</p>
          </div>}
        </div>
      </div>
    </>}
  </section>;
}
