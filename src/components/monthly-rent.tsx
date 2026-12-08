"use client";
import { useRef, useState } from "react";
import { CircleCheck, Clock3 } from "lucide-react";
import { monthlyRentRows, monthLabel, rupees } from "@/lib/rules";
import type { Data, RentRecord } from "@/lib/types";
import { Button } from "./ui/button";

export function MonthlyRent({ data, month, apartmentId, loaded, syncStatus, onPayment }: {
  data: Data;
  month: string;
  apartmentId: string;
  loaded: boolean;
  syncStatus: string;
  onPayment: (record: RentRecord) => void;
}) {
  const [selected, setSelected] = useState<"Paid" | "Due">("Due");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const rows = monthlyRentRows(data, month, apartmentId);
  const paid = rows.filter((row) => row.due === 0);
  const due = rows.filter((row) => row.due > 0);
  const visible = selected === "Paid" ? paid : due;
  const tabs = ["Paid", "Due"] as const;
  return (
    <section className="monthly-rent" aria-label="Monthly rent">
      <p className="rent-sync" role="status">{syncStatus}</p>
      {loaded && <>
        <dl className="rent-summary">
          <div><dt>Expected rent</dt><dd>{rupees(rows.reduce((sum, row) => sum + row.record.amount_due, 0))}</dd></div>
          <div><dt>Collected</dt><dd>{rupees(rows.reduce((sum, row) => sum + row.paid, 0))}</dd></div>
          <div><dt>Still due</dt><dd>{rupees(rows.reduce((sum, row) => sum + row.due, 0))}</dd></div>
        </dl>
        <div className="panel rent-panel">
          <div className="section-heading">
            <div><h2>{monthLabel(month)}</h2><p>Residents grouped by their rent balance for this month.</p></div>
          </div>
          <div className="rent-tabs" role="tablist" aria-label="Rent payment status">
            {tabs.map((tab, index) => {
              const Icon = tab === "Paid" ? CircleCheck : Clock3;
              return <button key={tab} ref={(element) => { tabRefs.current[index] = element; }} type="button"
                role="tab" id={`rent-tab-${tab}`} aria-controls="rent-status-panel" aria-selected={selected === tab}
                aria-label={`${tab} ${tab === "Paid" ? paid.length : due.length}`}
                tabIndex={selected === tab ? 0 : -1} onClick={() => setSelected(tab)}
                onKeyDown={(event) => {
                  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                  event.preventDefault();
                  const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : 1 - index;
                  setSelected(tabs[next]);
                  tabRefs.current[next]?.focus();
                }}>
                <Icon size={18} />{tab}<span>{tab === "Paid" ? paid.length : due.length}</span>
              </button>;
            })}
          </div>
          <div id="rent-status-panel" role="tabpanel" aria-labelledby={`rent-tab-${selected}`} tabIndex={0}>
            <p className="rent-list-note">{selected === "Due" ? "Unpaid and part-paid rent appears here, including overdue balances." : "Rent with no remaining balance appears here."} Each row is one resident’s monthly rent record.</p>
            {visible.length ? <ul className="rent-list">
              {visible.map((row) => <li className="rent-row" key={row.record.id}>
                <div className="rent-resident">
                  <h3>{row.resident?.full_name || "Resident unavailable"}</h3>
                  <p>{row.apartment?.name || "Apartment unavailable"} · Room {row.unit?.flat_number || "—"}</p>
                  <small>{row.unit?.unit_type || "Unit type unavailable"}</small>
                  <span className={`badge ${row.status.toLowerCase()}`}>{row.status === "Pending" ? "Due" : row.status}</span>
                  {row.paid > 0 && row.due > 0 && <small>Part-paid</small>}
                </div>
                <dl className="rent-amounts">
                  <div><dt>Rent</dt><dd>{rupees(row.record.amount_due)}</dd></div>
                  <div><dt>Paid</dt><dd>{rupees(row.paid)}</dd></div>
                  <div><dt>Due</dt><dd>{rupees(row.due)}</dd></div>
                </dl>
                <div className="rent-action">
                  <small>Due {new Date(`${row.record.due_date}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}</small>
                  {row.due > 0 && <Button onClick={() => onPayment(row.record)}>Record payment</Button>}
                </div>
              </li>)}
            </ul> : <div className="empty-state compact">
              <h3>{!rows.length ? "No rent records for this month" : selected === "Due" ? "All rent is settled for this month" : "No fully paid rent yet"}</h3>
              <p>{!rows.length ? "Choose another month or apartment. Vacant units have no resident rent to collect." : selected === "Due" ? "Residents with a remaining balance will appear here automatically." : "Residents move here when their monthly balance reaches zero."}</p>
            </div>}
          </div>
        </div>
      </>}
    </section>
  );
}
