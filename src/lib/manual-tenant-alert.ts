import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { emptyData, type Data } from "./types";
import { istToday, monthOf, monthLabel, shiftMonth } from "./rules";
import { tenantReminderPlan } from "./tenant-reminders";
import { sendEmail } from "./notifications";
import { serviceClient } from "./daily-job";
import { dateSchema } from "./validation";

export const manualAlertSchema = z.strictObject({
  unitId: z.uuid(),
  month: dateSchema.refine((value) => value.endsWith("-01") && value >= "2000-01-01" && value <= monthOf(istToday())),
});
export class ManualAlertError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function loadBill(client: SupabaseClient, unitId: string, month: string): Promise<Data> {
  const generated = await client.rpc("ensure_rents");
  if (generated.error) throw new Error("Could not generate rents");
  const unit = await client.from("units").select("*").eq("id", unitId).maybeSingle();
  if (unit.error) throw new Error("Could not read unit");
  if (!unit.data) throw new ManualAlertError(404, "This flat no longer exists or is unavailable.");
  const apartment = await client.from("apartments").select("*").eq("id", unit.data.apartment_id).single();
  if (apartment.error) throw new Error("Could not read apartment");
  const data: Data = { ...emptyData, units: [unit.data], apartments: [apartment.data] };
  await Promise.all((["tenancies", "tenants", "rent_records", "payments", "utility_bills"] as const).map(async (table) => {
    const records = [];
    for (let start = 0; ; start += 1000) {
      let query = client.from(table).select(table === "tenants" ? "*,tenancies!inner(unit_id)"
        : table === "payments" ? "*,rent_records!inner(unit_id,month)" : "*");
      if (table === "tenants") query = query.eq("tenancies.unit_id", unitId);
      else if (table === "payments") query = query.eq("rent_records.unit_id", unitId).eq("rent_records.month", month);
      else query = query.eq("unit_id", unitId);
      if (table === "rent_records") query = query.eq("month", month);
      if (table === "utility_bills") query = query.eq("month", shiftMonth(month, -1));
      const result = await query.order("id").range(start, start + 999);
      if (result.error || !result.data) throw new Error(`Could not read ${table}`);
      records.push(...result.data);
      if (result.data.length < 1000) break;
    }
    Object.assign(data, { [table]: records });
  }));
  return data;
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
  const hash = createHash("sha256").update(JSON.stringify([email.data, reminder.text])).digest("hex");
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
    providerId = await sendEmail(email.data, `Bhara · ${monthLabel(month)} rent payment reminder`, reminder.text, key);
  } catch {
    const failed = await db.from("notification_log").update({ status: "failed", error: "Email submission could not be confirmed. Check mail settings and the sender's Sent folder before retrying." }).eq("id", id);
    throw new ManualAlertError(502, failed.error
      ? "Email submission could not be confirmed and the delivery log could not be updated. Check the sender’s Sent folder before retrying."
      : "Email submission could not be confirmed. Check mail settings and the sender’s Sent folder before retrying.");
  }
  const logged = await db.from("notification_log").update({ status: "sent", sent_at: new Date().toISOString(), provider_message_id: providerId ?? null, error: null }).eq("id", id);
  // Keep an accepted email reserved even if recording its receipt fails.
  return { alreadySent: false, warning: logged.error ? "Email submitted, but its delivery log could not be updated. Do not resend." : undefined };
}
