"use client";
import { useMemo, useState } from "react";
import type { Data, Unit } from "@/lib/types";
import { istToday, monthLabel, monthOf, rupees } from "@/lib/rules";
import { tenantPaymentAnalysis } from "@/lib/tenant-analysis";
import { Field } from "./forms";
import { Button } from "./ui/button";
import { PaginatedList } from "./ui/paginated-list";

const statusLabels = { paid: "Paid", overdue: "Overdue", pending: "Not overdue yet", incomplete: "Check bill" };

export function TenantAnalysis({ data, month, apartmentId, loaded, stale, onDetails }: {
  data: Data; month: string; apartmentId: string; loaded: boolean; stale: boolean; onDetails: (unit: Unit) => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const today = istToday();
  const throughMonth = month < monthOf(today) ? month : monthOf(today);
  const rows = useMemo(() => tenantPaymentAnalysis(data, throughMonth, apartmentId, today), [data, throughMonth, apartmentId, today]);
  const visible = rows.filter((row) => `${row.tenant.full_name} ${row.apartment?.name ?? ""} ${row.unit.flat_number}`.toLowerCase().includes(search.trim().toLowerCase())
    && (filter === "all" || filter === "danger" && row.danger || filter === "overdue" && row.overdueCount > 0 || filter === "review" && row.incompleteCount > 0));
  const overdueTotal = visible.reduce((sum, row) => sum + Math.round(row.overdueDue * 100), 0) / 100;
  return <section className="panel tenant-analysis" aria-label="Tenant payment analysis">
    <div className="section-heading"><div><h2>Tenant payment analysis</h2><p>See who still needs to pay and which bills need checking.</p></div></div>
    {!loaded ? <p role="status">Waiting for tenant payment records.</p> : <>
      <p className="muted">Bills through {monthLabel(throughMonth)}. Each card shows one tenant in one flat, including past residents.</p>
      {stale && <p role="status">Showing the last loaded records. Refresh when connected to confirm current balances.</p>}
      {data.utility_bills_error && <p className="error" role="alert">Utility records are unavailable. Refresh records to confirm balances.</p>}
      {!rows.length ? <p>No tenant history yet. Add tenants and record their monthly bills to see payment analysis.</p> : <>
        <div className="analysis-filters">
          <Field label="Find a tenant"><input type="search" placeholder="Name, apartment, or flat" value={search} onChange={(event) => setSearch(event.target.value)} /></Field>
          <Field label="Show"><select value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="all">All tenants</option><option value="overdue">Overdue bills</option><option value="danger">Needs follow-up</option><option value="review">Bills to check</option>
          </select></Field>
        </div>
        <dl className="rent-summary analysis-summary">
          <div><dt>Overdue total</dt><dd>{data.utility_bills_error ? "Unavailable" : rupees(overdueTotal)}</dd><small>Complete bills only</small></div>
          <div><dt>Tenants overdue</dt><dd>{data.utility_bills_error ? "—" : new Set(visible.filter((row) => row.overdueCount > 0).map((row) => row.tenant.id)).size}</dd><small>Have an unpaid bill past its due date</small></div>
          <div><dt>Tenants to check</dt><dd>{new Set(visible.filter((row) => row.incompleteCount > 0).map((row) => row.tenant.id)).size}</dd><small>Have missing or shared bill details</small></div>
        </dl>
        {!visible.length ? <p role="status">No tenants match these filters.</p> : <PaginatedList key={JSON.stringify([apartmentId, throughMonth, search, filter])} items={visible} label="Tenant analysis">{(page) => <div className="analysis-list">{page.map((row) => {
          const confirmed = row.months.filter((entry) => entry.due !== null);
          const balance = confirmed.reduce((sum, entry) => sum + Math.round(entry.due! * 100), 0) / 100;
          const status = row.danger ? "Follow up" : row.overdueCount ? "Overdue" : row.incompleteCount ? "Check bills" : balance > 0 ? "Payment pending" : row.months.length ? "Paid" : "No bills yet";
          return <article key={row.key} className={`analysis-tenant${row.danger ? " analysis-danger" : ""}`}>
            <div className="analysis-tenant-heading"><div><h3>{row.tenant.full_name}</h3><p>{row.apartment?.name} · Flat {row.unit.flat_number}</p></div>
              <span className={`badge ${row.overdueCount ? "overdue" : row.incompleteCount ? "analysis-incomplete" : balance > 0 ? "pending" : row.months.length ? "paid" : "vacant"}`}>{status}</span>
            </div>
            <div className="analysis-balance-row">
              <dl><dt>{row.incompleteCount ? "Known balance due" : "Balance due"}</dt><dd>{confirmed.length ? rupees(balance) : row.months.length ? "Needs checking" : "—"}</dd></dl>
              <Button type="button" variant="secondary" onClick={() => onDetails(row.unit)}>View flat details</Button>
            </div>
            {row.overdueCount > 0 && <p className="text-red">{rupees(row.overdueDue)} overdue across {row.overdueCount} {row.overdueCount === 1 ? "month" : "months"}.</p>}
            {row.danger && <p className="text-red">{row.longestStreak} consecutive months unpaid: {monthLabel(row.dangerStart)} – {monthLabel(row.dangerEnd)}.</p>}
            {row.incompleteCount > 0 && <p className="muted">{row.incompleteCount} {row.incompleteCount === 1 ? "month needs" : "months need"} bill details and {row.incompleteCount === 1 ? "is" : "are"} excluded from this balance. Open Monthly bills to check.</p>}
            {row.months.length > 0 ? <details className="analysis-history">
              <summary>Monthly bills ({row.months.length})</summary>
              <PaginatedList key={JSON.stringify([row.key, throughMonth])} items={[...row.months].reverse()} label={`Monthly bills for ${row.tenant.full_name}, flat ${row.unit.flat_number}`}>{(entries) => entries.map((entry) => <section className="analysis-bill" key={entry.month} aria-label={monthLabel(entry.month)}>
                <div className="analysis-tenant-heading"><h4>{monthLabel(entry.month)}</h4><span className={`badge analysis-${entry.status}`}>{statusLabels[entry.status]}</span></div>
                <dl className="rent-amounts">
                  <div><dt>Total bill</dt><dd>{entry.expected === null ? "Unconfirmed" : rupees(entry.expected)}</dd></div>
                  <div><dt>Paid</dt><dd>{entry.collected === null ? "Unconfirmed" : rupees(entry.collected)}</dd></div>
                  <div><dt>Left to pay</dt><dd>{entry.due === null ? "Unconfirmed" : rupees(entry.due)}</dd></div>
                </dl>
                <p className="muted">Still unpaid — Rent: {rupees(entry.rentDue)} · Electricity: {entry.electricityDue === null ? "Unconfirmed" : rupees(entry.electricityDue)} · Water: {entry.waterDue === null ? "Unconfirmed" : rupees(entry.waterDue)}</p>
                {entry.reason && <p className="analysis-review-note">{entry.reason}</p>}
              </section>)}</PaginatedList>
            </details> : <p className="muted">No monthly bills recorded yet.</p>}
          </article>;
        })}</div>}</PaginatedList>}
      </>}
      <details className="analysis-explanation"><summary>What these numbers mean</summary>
        <p>A bill includes that month’s rent plus the previous month’s electricity and water. Any balance left after the 5th is overdue.</p>
        <p>Follow up means at least two consecutive months still have an overdue balance. Missing months break the run. Missing or shared bills are marked for checking instead of guessing a total.</p>
        <p>Amounts cover saved bills through {monthLabel(throughMonth)} and use payments recorded so far. They show what is still unpaid, not whether a tenant originally paid on time. Search and filters also update the summary.</p>
      </details>
    </>}
  </section>;
}
