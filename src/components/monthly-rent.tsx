"use client";
import { useRef, useState } from "react";
import { CircleCheck, Clock3 } from "lucide-react";
import { istToday, monthOf, monthlyBillRows, monthlyTotals, monthLabel, paidFor, rupees, shiftMonth, totalBillDueDate } from "@/lib/rules";
import { tenantReminderPlan } from "@/lib/tenant-reminders";
import { TenantEmailAlert } from "./tenant-email-alert";
import type { Data, RentRecord, UtilityBill } from "@/lib/types";
import { Button } from "./ui/button";
import { PaginatedList } from "./ui/paginated-list";

export function MonthlyRent({ data, month, apartmentId, loaded, syncStatus, onPayment, onUtilityPayment, onUtilities, onRefresh }: {
  data: Data; month: string; apartmentId: string; loaded: boolean; syncStatus: string;
  onPayment: (record: RentRecord) => void;
  onUtilityPayment: (bill: UtilityBill) => void;
  onUtilities: () => void;
  onRefresh: () => Promise<void>;
}) {
  const [selected, setSelected] = useState<"Paid" | "Due">("Due");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const rows = monthlyBillRows(data, month, apartmentId);
  const totals = monthlyTotals(data, month, apartmentId);
  const reminders = tenantReminderPlan(data, istToday(), month);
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
        <div className="section-heading"><div><h2>{monthLabel(month)}</h2><p>Full base rent for {monthLabel(month)} + electricity and water for {monthLabel(shiftMonth(month, -1))}. Mid-month move-ins pay the full month’s rent. Recorded payments are deducted once.</p><p>Total bill due: {totalBillDueDate(month)} · Reminders begin the following day.</p></div></div>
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
          {visible.length ? <PaginatedList key={JSON.stringify([month, apartmentId, selected])} items={visible} label="Rent">{(pageRows) => <ul className="rent-list">{pageRows.map((row) => <li className="rent-row" key={row.unit.id}>
            <div className="rent-resident">
              <h3>{row.apartment?.name || "Apartment unavailable"} · Flat {row.unit.flat_number}</h3>
              <p>{row.residents.length ? [...new Set(row.residents.map((item) => item.resident?.full_name || "Resident unavailable"))].join(" / ") : "No rent recorded for this flat this month"}</p>
              <small>{row.unit.unit_type}</small>
              <span className={`badge ${row.complete && row.due === 0 ? "paid" : "pending"}`}>{!row.complete ? "Awaiting utility bills" : row.due > 0 ? "Due" : "Paid"}</span>
              {row.paid > 0 && row.due > 0 && <small>Part-paid</small>}
            </div>
            <dl className="rent-amounts monthly-bill-amounts">
              <div><dt>Base rent · {monthLabel(month)}</dt><dd>{rupees(row.baseRent)}</dd></div>
              <div><dt>Electricity · {monthLabel(row.utilityMonth)}</dt><dd>{data.utility_bills_error ? "Unavailable" : row.electricity ? rupees(row.electricityAmount) : "Not entered"}</dd></div>
              <div><dt>Water · {monthLabel(row.utilityMonth)}</dt><dd>{data.utility_bills_error ? "Unavailable" : row.water ? rupees(row.waterAmount) : "Not entered"}</dd></div>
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
              {row.due > 0 && month <= monthOf(istToday()) && <TenantEmailAlert
                key={`${row.unit.id}:${month}:${row.due}:${reminders.reminders.find((item) => item.unitId === row.unit.id)?.tenant.email}`}
                unitId={row.unit.id} month={month} onRefresh={onRefresh}
                reason={reminders.issues.find((item) => item.unitId === row.unit.id)?.reason
                  || (!reminders.reminders.find((item) => item.unitId === row.unit.id)?.tenant.email ? "Add an email address in the tenant’s details." : undefined)}
              />}
            </div>
          </li>)}</ul>}</PaginatedList> : <div className="empty-state compact">
            <h3>{!rows.length ? "No bills for this month" : selected === "Due" ? "All monthly bills are settled" : "No fully paid monthly bills yet"}</h3>
            <p>{!rows.length ? "Choose another month or apartment, or enter this month’s charges." : "A flat appears in Paid when both utility bills are entered and its full monthly balance is settled."}</p>
          </div>}
        </div>
      </div>
    </>}
  </section>;
}
