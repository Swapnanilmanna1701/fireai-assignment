import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { serviceClient } from "./daily-job";
import { loadBill } from "./manual-tenant-alert";
import { tenantReminderPlan } from "./tenant-reminders";
import { deliverTenantReminder } from "./tenant-delivery";
import { emailFailureMessage } from "./email-errors";
import { istToday } from "./rules";
import type { ScheduledTenantEmail } from "./email-schedule";

async function dispatch(db: SupabaseClient, job: ScheduledTenantEmail) {
  let status: ScheduledTenantEmail["status"] = "skipped";
  let error: string | null = null;
  let logId: string | null = null;
  let accepted = false;
  try {
    const data = await loadBill(db, job.unit_id, job.billing_month);
    const plan = tenantReminderPlan(data, istToday(), job.billing_month);
    const reminder = plan.reminders.find((item) => item.unitId === job.unit_id);
    if (!plan.overdue) error = "This bill is not overdue.";
    else if (!reminder) error = plan.issues[0]?.reason ?? "The bill is already paid or no longer exists.";
    else if (reminder.tenant.id !== job.tenant_id) error = "The billed tenant changed. Review the recipient before scheduling again.";
    else if (!reminder.tenant.reminder_email || !z.email().max(254).safeParse(reminder.tenant.email).success)
      error = "Email reminders are disabled or the recipient email is missing or invalid.";
    else {
      const key = `scheduled-email:${job.id}`;
      const claim = await db.rpc("claim_notification", { p_key: key, p_channel: "tenant_email", p_subjects: [reminder.key], p_attempts: 1 });
      if (claim.error || !claim.data) throw new Error("Could not reserve delivery");
      logId = claim.data;
      const metadata = await db.from("notification_log").update({ recipient_unit_id: job.unit_id, recipient_tenant_id: job.tenant_id, billing_month: job.billing_month }).eq("id", logId);
      if (metadata.error) throw new Error("Could not record recipient");
      const receipt = await deliverTenantReminder("tenant_email", reminder, key);
      accepted = true;
      const logged = await db.from("notification_log").update({ status: "sent", sent_at: new Date().toISOString(), provider_message_id: receipt ?? null, error: null }).eq("id", logId);
      status = "sent";
      if (logged.error) error = "Email submitted, but its delivery log could not be updated. Do not resend.";
    }
  } catch (cause) {
    status = accepted ? "sent" : "failed";
    error = accepted ? "Email submitted, but its delivery log could not be updated. Do not resend." : emailFailureMessage(cause);
    if (logId && !accepted) {
      const logged = await db.from("notification_log").update({ status: "failed", error }).eq("id", logId);
      if (logged.error) error += " The delivery log could not be updated.";
    }
  }
  const finished = await db.from("scheduled_tenant_emails").update({ status, error, finished_at: new Date().toISOString() }).eq("id", job.id).eq("status", "sending");
  if (finished.error) throw new Error("Could not record scheduled delivery result");
  return status;
}

export async function runScheduledEmails(db = serviceClient(), deadline = Date.now() + 45000) {
  const result = { sent: 0, failed: 0, skipped: 0 };
  async function worker() {
    while (Date.now() + 20000 < deadline) {
      const claim = await db.rpc("claim_scheduled_tenant_email");
      if (claim.error) throw new Error("Could not claim scheduled email. Apply migration 012.");
      const job: ScheduledTenantEmail | undefined = claim.data?.[0];
      if (!job) return;
      const status = await dispatch(db, job);
      if (status === "sent" || status === "failed" || status === "skipped") result[status]++;
    }
  }
  const workers = await Promise.allSettled([worker(), worker(), worker()]);
  const failure = workers.find((worker) => worker.status === "rejected");
  if (failure?.status === "rejected") throw failure.reason;
  return result;
}
