import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Data } from "./types";
import { istToday, monthLabel } from "./rules";
import { tenantReminderPlan } from "./tenant-reminders";
import { sendEmail } from "./notifications";
import { emailFailureMessage } from "./email-errors";
import { serviceClient } from "./daily-job";
import { readBill, BillError as ManualAlertError } from "./bill-data";
export { readBill, billRequestSchema as manualAlertSchema, BillError as ManualAlertError } from "./bill-data";
import { tenantEmailContent } from "./demo-payment-links";

export async function loadBill(client: SupabaseClient, unitId: string, month: string): Promise<Data> {
  const generated = await client.rpc("ensure_rents");
  if (generated.error) throw new Error("Could not generate rents");
  return readBill(client, unitId, month);
}

export async function sendManualTenantAlert(client: SupabaseClient, unitId: string, month: string) {
  const data = await loadBill(client, unitId, month);
  const today = istToday();
  const plan = tenantReminderPlan(data, today, month);
  const issue = plan.issues.find((item) => item.unitId === unitId);
  if (issue) throw new ManualAlertError(409, issue.reason);
  const reminder = plan.reminders.find((item) => item.unitId === unitId);
  if (!reminder) throw new ManualAlertError(409, "There is no unpaid bill for this flat and month. Refresh the rent list.");
  const email = z.email().max(254).safeParse(reminder.tenant.email?.trim());
  if (!email.success) throw new ManualAlertError(409, "Add a valid email address in this tenant’s details before sending an alert.");
  // Separate subjects keep manual alerts from suppressing scheduled reminders.
  const subject = `manual-tenant-bill:${unitId}:${month}:${reminder.tenant.id}`;
  const { text, html } = tenantEmailContent(reminder);
  const hash = createHash("sha256").update(JSON.stringify([email.data, text])).digest("hex");
  const key = `${subject}:${today}:${hash}`;
  const db = serviceClient();
  const claim = await db.rpc("claim_notification", { p_key: key, p_channel: "tenant_email", p_subjects: [subject], p_attempts: 1 });
  if (claim.error) throw new Error("Could not reserve email delivery");
  let id = claim.data;
  if (!id) {
    const previous = await db.from("notification_log").select("id,status,attempts").eq("alert_key", key).single();
    if (previous.error) throw new Error("Could not check previous delivery");
    if (previous.data.status === "sent") return { alreadySent: true };
    if (previous.data.status !== "failed" || previous.data.attempts >= 31)
      throw new ManualAlertError(409, "This email is already being processed or needs review. Check the delivery log before trying again.");
    const retry = await db.from("notification_log").update({ status: "sending", error: null, attempts: previous.data.attempts + 1 })
      .eq("id", previous.data.id).eq("status", "failed").eq("attempts", previous.data.attempts).select("id").maybeSingle();
    if (retry.error) throw new Error("Could not reserve retry");
    if (!retry.data) throw new ManualAlertError(409, "This email is already being processed.");
    id = retry.data.id;
  }
  const metadata = await db.from("notification_log").update({ recipient_unit_id: unitId, recipient_tenant_id: reminder.tenant.id, billing_month: month }).eq("id", id);
  if (metadata.error) throw new Error("Could not record email recipient");
  let providerId;
  try {
    providerId = await sendEmail(email.data, `Bhara · ${monthLabel(month)} rent payment reminder`, text, key, html);
  } catch (error) {
    const message = emailFailureMessage(error);
    const failed = await db.from("notification_log").update({ status: "failed", error: message }).eq("id", id);
    throw new ManualAlertError(502, message + (failed.error ? " The delivery log could not be updated." : ""));
  }
  const logged = await db.from("notification_log").update({ status: "sent", sent_at: new Date().toISOString(), provider_message_id: providerId ?? null, error: null }).eq("id", id);
  // Keep an accepted email reserved even if recording its receipt fails.
  return { alreadySent: false, warning: logged.error ? "Email submitted, but its delivery log could not be updated. Do not resend." : undefined };
}
