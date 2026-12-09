"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Data } from "@/lib/types";
import { istToday, monthLabel, monthOf } from "@/lib/rules";
import { tenantReminderPlan } from "@/lib/tenant-reminders";
import { emailScheduleSchema, scheduledTime, type ScheduledTenantEmail } from "@/lib/email-schedule";
import { rpc, supabase } from "@/lib/supabase";
import { Field, Form } from "./forms";
import { Button } from "./ui/button";
import { PaginatedList } from "./ui/paginated-list";

export function EmailSchedules({ data, onSaved }: { data: Data; onSaved: () => Promise<void> }) {
  const [month, setMonth] = useState(monthOf(istToday()));
  const [jobs, setJobs] = useState<ScheduledTenantEmail[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [cancelling, setCancelling] = useState("");
  const request = useRef<{ signature: string; batch: string } | null>(null);
  const revision = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++revision.current;
    try {
      if (!supabase) throw new Error("Connect Supabase first.");
      const rows: ScheduledTenantEmail[] = [];
      for (let start = 0; ; start += 1000) {
        const result = await supabase.from("scheduled_tenant_emails").select("*").order("scheduled_at", { ascending: false }).order("id").range(start, start + 999);
        if (result.error) throw new Error("Could not load scheduled emails. Apply database migration 012 if scheduling has not been set up, then refresh.");
        rows.push(...result.data);
        if (result.data.length < 1000) break;
      }
      if (current === revision.current) { setJobs(rows); setLoaded(true); setError(""); }
    } catch (cause) {
      if (current === revision.current) { setLoaded(false); setError(cause instanceof Error ? cause.message : "Could not load schedules."); }
    }
  }, []);
  useEffect(() => { void refresh(); return () => { revision.current++; }; }, [data, refresh]);
  const plan = tenantReminderPlan(data, istToday(), month);
  const recipients = plan.reminders.filter((item) => item.tenant.reminder_email && item.tenant.email)
    .map((item) => ({ unit_id: item.unitId, tenant_id: item.tenant.id }));
  const checked = Date.parse(data.settings[0]?.email_scheduler_checked_at ?? "");
  const connected = Number.isFinite(checked) && checked <= Date.now() && Date.now() - checked < 180000;
  const batches = [...new Set(jobs.map((job) => job.batch_id))].map((id) => ({ id, jobs: jobs.filter((job) => job.batch_id === id) }));
  return <section className="panel" aria-label="Scheduled overdue emails">
    <h2>Schedule overdue emails</h2>
    <p>Choose a billing month and a delivery date and time in India Standard Time (IST). The app checks every minute and submits eligible emails after that time, even when this page is closed. Inbox arrival depends on the email provider.</p>
    <p className="muted">These are one-time emails. Pending schedules take priority over daily automatic emails for the same bill. Only tenants with email reminders enabled are included. Paid or incomplete bills and disabled recipients are skipped when the schedule runs.</p>
    {!connected && <p role="status">Scheduling is not connected or its last check is overdue. Complete scheduler setup or restore the scheduler connection before creating new schedules.</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    <fieldset className="schedule-fields" disabled={!loaded || !connected}>
      <Form label={`Schedule ${recipients.length} emails`} onSubmit={async (form) => {
        setMessage("");
        const input = emailScheduleSchema.safeParse({ month, date: form.get("date"), time: form.get("time") });
        if (!input.success) throw new Error(input.error.issues[0].message);
        if (!recipients.length) throw new Error("No eligible unpaid bills. Complete the bills and enable tenant email reminders first.");
        const scheduledAt = scheduledTime(input.data.date, input.data.time);
        const signature = JSON.stringify([month, scheduledAt, recipients]);
        if (request.current?.signature !== signature) request.current = { signature, batch: crypto.randomUUID() };
        const count = await rpc("schedule_tenant_emails", { p_batch: request.current.batch, p_month: month, p_scheduled_at: scheduledAt, p_recipients: recipients });
        setMessage(`${count} emails scheduled for ${input.data.date} at ${input.data.time} IST. Flats with an existing pending schedule are excluded.`);
        await Promise.all([refresh(), onSaved()]);
      }}>
        <Field label="Billing month for scheduled emails"><input type="month" required min="2000-01" max={istToday().slice(0, 7)} value={month.slice(0, 7)} onChange={(event) => { if (event.target.value) setMonth(`${event.target.value}-01`); }} /></Field>
        <div className="form-row">
          <Field label="Email delivery date (IST)"><input name="date" type="date" required min={istToday()} /></Field>
          <Field label="Email delivery time (IST)"><input name="time" type="time" required /></Field>
        </div>
        <p className="muted">{recipients.length} unpaid bills have complete charges and an enabled email recipient. No email is sent when you save this schedule.</p>
      </Form>
    </fieldset>
    <div className="section-heading"><h3>Scheduled deliveries</h3><Button type="button" variant="ghost" onClick={async () => { await Promise.all([refresh(), onSaved()]); }}>Refresh schedules</Button></div>
    {!jobs.length && loaded && <p>No scheduled emails yet.</p>}
    <PaginatedList items={batches} label="Email schedules">{(page) => page.map((batch) => {
      const pending = batch.jobs.filter((job) => job.status === "pending").length;
      const first = batch.jobs[0];
      return <details key={batch.id}>
        <summary>{new Date(first.scheduled_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST · {monthLabel(first.billing_month)} · {batch.jobs.length} emails · {pending} pending</summary>
        {pending > 0 && <Button type="button" variant="secondary" disabled={!!cancelling} onClick={async () => {
          setCancelling(batch.id); setError("");
          try {
            const count = await rpc("cancel_scheduled_emails", { p_batch: batch.id });
            setMessage(`${count} pending emails cancelled. Emails already being submitted cannot be cancelled.`);
            await Promise.all([refresh(), onSaved()]);
          } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not cancel schedule."); }
          finally { setCancelling(""); }
        }}>Cancel pending emails</Button>}
        <PaginatedList items={batch.jobs} label="Scheduled recipients">{(pageJobs) => pageJobs.map((job) => {
          const unit = data.units.find((item) => item.id === job.unit_id);
          return <div className="record-row" key={job.id}><div>
            <strong>{data.apartments.find((item) => item.id === unit?.apartment_id)?.name} · Flat {unit?.flat_number ?? "Unavailable"}</strong>
            <small>{job.status === "sent" ? "Submitted" : job.status}{job.error ? ` · ${job.error}` : ""}</small>
          </div></div>;
        })}</PaginatedList>
      </details>;
    })}</PaginatedList>
  </section>;
}
