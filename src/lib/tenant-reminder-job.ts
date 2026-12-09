import type { SupabaseClient } from "@supabase/supabase-js";
import type { Data, NotificationLog } from "./types";
import { defaultSettings } from "./types";
import { tenantReminderAttempt, tenantReminderPlan, whatsappRecipient } from "./tenant-reminders";
import { deliverTenantReminder } from "./tenant-delivery";
import { emailFailureMessage } from "./email-errors";

export async function runTenantReminders(db: SupabaseClient, data: Data, today: string, deadline: number) {
  const settings = data.settings[0] ?? defaultSettings;
  const result = { sent: 0, failed: 0, skipped: 0, pending: 0, needsReview: 0 };
  if (!settings.tenant_reminders_enabled) return result;
  const plan = tenantReminderPlan(data, today);
  result.needsReview = plan.issues.length;
  if (!plan.overdue || data.utility_bills_error) return result;
  const scheduled = new Set<string>();
  if (settings.email_scheduler_checked_at) {
    for (let start = 0; ; start += 1000) {
      const queued = await db.from("scheduled_tenant_emails").select("unit_id,billing_month").in("status", ["pending", "sending"]).order("id").range(start, start + 999);
      if (queued.error) throw new Error("Could not check owner-scheduled emails");
      for (const job of queued.data) scheduled.add(`${job.unit_id}:${job.billing_month}`);
      if (queued.data.length < 1000) break;
    }
  }
  const jobs = plan.reminders.flatMap((reminder) => (["tenant_email", "tenant_whatsapp"] as const).flatMap((channel) => {
    if (channel === "tenant_email" && scheduled.has(`${reminder.unitId}:${reminder.month}`)) { result.skipped++; return []; }
    const enabled = channel === "tenant_email" ? reminder.tenant.reminder_email && reminder.tenant.email
      : reminder.tenant.reminder_whatsapp && whatsappRecipient(reminder.tenant.phone);
    if (!enabled) { result.skipped++; return []; }
    const attempt = tenantReminderAttempt(reminder, data.notification_log, channel, settings, today);
    if (!attempt) { result.skipped++; return []; }
    return [{ reminder, channel, attempt }];
  }));
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      if (Date.now() + 16000 > deadline) return;
      const { reminder, channel, attempt } = jobs[next++];
      const key = `${reminder.key}:${channel}:${today}`;
      const { data: id, error } = await db.rpc("claim_notification", { p_key: key, p_channel: channel, p_subjects: [reminder.key], p_attempts: attempt });
      if (error) throw new Error("Could not claim tenant reminder. Apply 007_tenant_reminders.sql.");
      if (!id) { result.skipped++; continue; }
      const recipient = { recipient_tenant_id: reminder.tenant.id, recipient_unit_id: reminder.unitId, billing_month: reminder.month };
      const { error: recipientError } = await db.from("notification_log").update(recipient).eq("id", id);
      if (recipientError) throw new Error("Could not record reminder recipient");
      let update: Partial<NotificationLog>;
      try {
        // Stable across a failed retry; Resend uses this to avoid duplicate submissions.
        const receipt = await deliverTenantReminder(channel, reminder, `${reminder.key}:${channel}`);
        update = { status: "sent", sent_at: new Date().toISOString(), error: null, provider_message_id: receipt ?? null };
        result.sent++;
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        update = { status: "failed", error: channel === "tenant_email" ? emailFailureMessage(error) : /^(Set |Install |Enable |Provider returned |WhatsApp provider returned |[A-Z_]+ is not configured)/.test(message)
          ? message : "Delivery failed. Check provider configuration and recipient details." };
        result.failed++;
      }
      const { error: logError } = await db.from("notification_log").update(update).eq("id", id);
      if (logError) throw new Error("Tenant reminder result could not be recorded");
    }
  }
  const workers = await Promise.allSettled([worker(), worker(), worker()]);
  const failure = workers.find((worker) => worker.status === "rejected");
  if (failure?.status === "rejected") throw failure.reason;
  result.pending = jobs.length - next;
  return result;
}
