"use client";
import { useMemo, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Data, Unit } from "@/lib/types";
import { istToday, monthLabel, monthOf, rupees, shiftMonth } from "@/lib/rules";
import { tenantPaymentAnalysis } from "@/lib/tenant-analysis";
import { Field } from "./forms";
import { Button } from "./ui/button";
import { PaginatedList } from "./ui/paginated-list";

const statusLabels = { paid: "Paid", overdue: "Overdue", pending: "Not due", incomplete: "Review", none: "No bill" };
const shortMonth = (month: string) => new Date(`${month}T12:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "Asia/Kolkata" });

export function TenantAnalysis({ data, month, apartmentId, loaded, stale, onDetails }: {
  data: Data; month: string; apartmentId: string; loaded: boolean; stale: boolean; onDetails: (unit: Unit) => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [selectedKey, setSelectedKey] = useState("");
  const chartRef = useRef<HTMLDivElement>(null);
  const today = istToday();
  const throughMonth = month < monthOf(today) ? month : monthOf(today);
  const rows = useMemo(() => tenantPaymentAnalysis(data, throughMonth, apartmentId, today), [data, throughMonth, apartmentId, today]);
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(throughMonth, i - 5));
  const visible = rows.filter((row) => `${row.tenant.full_name} ${row.apartment?.name ?? ""} ${row.unit.flat_number}`.toLowerCase().includes(search.trim().toLowerCase())
    && (filter === "all" || filter === "danger" && row.danger || filter === "overdue" && row.overdueCount > 0 || filter === "review" && row.incompleteCount > 0));
  const selected = visible.find((row) => row.key === selectedKey) ?? visible[0];
  const chart = months.map((month) => {
    const entry = selected?.months.find((item) => item.month === month);
    return { month, collected: entry?.collected ?? null, rentDue: entry?.due == null ? null : entry.rentDue,
      electricityDue: entry?.due == null ? null : entry.electricityDue, waterDue: entry?.due == null ? null : entry.waterDue };
  });
  return <section className="panel tenant-analysis" aria-label="Tenant payment analysis">
    <div className="section-heading"><div><h2>Tenant payment analysis</h2><p>Rent, electricity, and water payment history through {monthLabel(throughMonth)}.</p></div></div>
    {!loaded ? <p role="status">Waiting for tenant payment records.</p> : <>
      <p className="muted">Danger zone: a balance remains in two consecutive overdue months. Missing or shared bills need review.</p>
      {stale && <p role="status">Showing the last loaded records. Refresh when connected to confirm current balances.</p>}
      {data.utility_bills_error && <p className="error" role="alert">Utility records are unavailable. Combined balances and danger-zone checks cannot be confirmed.</p>}
      <dl className="rent-summary analysis-summary">
        <div><dt>Tenant histories</dt><dd>{rows.length}</dd></div>
        <div><dt>Danger zone</dt><dd>{data.utility_bills_error ? "Unavailable" : rows.filter((row) => row.danger).length}</dd></div>
        <div><dt>Needs bill review</dt><dd>{rows.filter((row) => row.incompleteCount > 0).length}</dd></div>
      </dl>
      <details><summary>How the analysis works</summary>
        <p>One history per tenant and flat, including former tenants. Bills become overdue after the 5th and include that month’s rent plus the previous month’s electricity and water. Any remaining balance counts, including partial payments and unpaid utilities.</p>
        <p>The timeline shows six months; danger-zone checks use all saved months through {monthLabel(throughMonth)}. Missing months break a consecutive run. Missing or ambiguous bills are excluded. Balances reflect all saved payments, not whether payments originally arrived on time.</p>
      </details>
      {!rows.length ? <p>No tenant history yet. Add tenants and record their monthly bills to see payment analysis.</p> : <>
        <div className="analysis-filters">
          <Field label="Search tenant history"><input type="search" placeholder="Tenant, apartment, or flat" value={search} onChange={(event) => setSearch(event.target.value)} /></Field>
          <Field label="Payment risk"><select value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="all">All tenants</option><option value="danger">Danger zone</option><option value="overdue">Has overdue bills</option><option value="review">Needs bill review</option>
          </select></Field>
        </div>
        {selected && <div className="analysis-chart" ref={chartRef} tabIndex={-1}>
          <h3>{selected.tenant.full_name} · {selected.apartment?.name} · Flat {selected.unit.flat_number}</h3>
          <p className="muted">Last six billing months. Blank months have no recorded bill or need review.</p>
          <div className="analysis-legend"><span className="analysis-collected">Paid</span><span className="analysis-rent">Rent due</span><span className="analysis-electricity">Electricity due</span><span className="analysis-water">Water due</span></div>
          {chart.some((entry) => entry.collected !== null) ? <div role="img" aria-label={`Paid and outstanding rent, electricity, and water for ${selected.tenant.full_name}. Exact amounts are in the monthly breakdown below.`}>
            <ResponsiveContainer width="100%" height={240}><BarChart data={chart}>
              <CartesianGrid strokeDasharray="3 4" vertical={false} stroke="#e6eae8" />
              <XAxis dataKey="month" tickFormatter={shortMonth} tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
              <YAxis width={42} tickFormatter={(value) => value >= 1000 ? `${value / 1000}k` : String(value)} tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
              <Tooltip labelFormatter={(value) => monthLabel(String(value))} formatter={(value) => rupees(Number(value))} />
              <Bar dataKey="collected" name="Paid" stackId="bill" fill="#246449" maxBarSize={32} isAnimationActive={false} />
              <Bar dataKey="rentDue" name="Rent due" stackId="bill" fill="#ad493c" isAnimationActive={false} />
              <Bar dataKey="electricityDue" name="Electricity due" stackId="bill" fill="#996c20" isAnimationActive={false} />
              <Bar dataKey="waterDue" name="Water due" stackId="bill" fill="#39759a" isAnimationActive={false} />
            </BarChart></ResponsiveContainer>
          </div> : <p>No complete bills to chart in these six months.</p>}
          <details><summary>Monthly breakdown · {selected.tenant.full_name}</summary>
            <PaginatedList key={selected.key} items={[...selected.months].reverse()} label="Tenant monthly breakdown">{(entries) => entries.map((entry) => <div className="record-row" key={entry.month}>
              <div><strong>{monthLabel(entry.month)} · {statusLabels[entry.status]}</strong>
                <small>Rent due: {rupees(entry.rentDue)} · Electricity due: {entry.electricityDue == null ? "Unconfirmed" : rupees(entry.electricityDue)} · Water due: {entry.waterDue == null ? "Unconfirmed" : rupees(entry.waterDue)}</small>
                {entry.reason ? <small>{entry.reason}</small> : <small>Total: {rupees(entry.expected!)} · Paid: {rupees(entry.collected!)} · Balance: {rupees(entry.due!)}</small>}
              </div>
            </div>)}</PaginatedList>
            {!selected.months.length && <p>No recorded monthly bills for this tenant yet.</p>}
          </details>
        </div>}
        {!visible.length ? <p>No tenants match these filters.</p> : <PaginatedList key={JSON.stringify([apartmentId, throughMonth, search, filter])} items={visible} label="Tenant analysis">{(page) => <div className="analysis-list">{page.map((row) => <article key={row.key} className={`analysis-tenant${row.danger ? " analysis-danger" : ""}`}>
          <div className="analysis-tenant-heading"><div><h3>{row.tenant.full_name}</h3><p>{row.apartment?.name} · Flat {row.unit.flat_number}</p></div>
            <span className={`badge ${row.danger ? "overdue" : row.overdueCount ? "pending" : "vacant"}`}>{row.danger ? "Danger zone" : row.overdueCount ? "Overdue" : row.incompleteCount ? "Needs review" : row.months.length ? "No overdue balance" : "No bills"}</span>
          </div>
          {row.danger && <p className="text-red">{row.longestStreak} consecutive overdue months: {monthLabel(row.dangerStart)} – {monthLabel(row.dangerEnd)}</p>}
          {row.overdueCount > 0 && <p>{rupees(row.overdueDue)} overdue across {row.overdueCount} complete bills</p>}
          {row.incompleteCount > 0 && <p className="muted">{row.incompleteCount} billing months need review and are excluded from danger-zone checks.</p>}
          <div className="analysis-timeline" aria-label={`Six-month payment history for ${row.tenant.full_name}`}>{months.map((month) => {
            const entry = row.months.find((item) => item.month === month);
            const status = entry?.status ?? "none";
            return <div key={month} className={`analysis-month analysis-${status}`} title={`${monthLabel(month)}: ${entry?.reason ?? (entry?.due != null ? `${rupees(entry.due)} due` : "No recorded rent bill")}`}>
              <span>{shortMonth(month)}</span><strong>{statusLabels[status]}</strong>
            </div>;
          })}</div>
          <div className="unit-table-actions"><Button type="button" variant="secondary" aria-pressed={selected?.key === row.key} onClick={() => { setSelectedKey(row.key); chartRef.current?.focus(); }}>Show chart</Button><Button type="button" variant="ghost" onClick={() => onDetails(row.unit)}>View flat details</Button></div>
        </article>)}</div>}</PaginatedList>}
      </>}
    </>}
  </section>;
}
