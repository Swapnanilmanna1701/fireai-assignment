import { createClient } from "@supabase/supabase-js";
import type { Data, NotificationLog } from "./types";
import { defaultSettings, emptyData } from "./types";
import { alertSubjects, dueSubjects } from "./alerts";
import { deliver } from "./notifications";
import { emailFailureMessage } from "./email-errors";
import { istToday } from "./rules";
import { runTenantReminders } from "./tenant-reminder-job";
export function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key)
    throw new Error("Server database credentials are not configured");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export async function runDaily(test = false) {
  const deadline = Date.now() + 50000;
  const db = serviceClient();
  const { error } = await db.rpc("ensure_rents");
  if (error) throw new Error("Monthly rent generation failed");
  // A crashed claim is made retryable on the following day, not by concurrent invocations.
  const stale = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { error: staleError } = await db
    .from("notification_log")
    .update({
      status: "failed",
      error: "Delivery interrupted; receipt could not be confirmed",
    })
    .eq("status", "sending")
    .lt("created_at", stale);
  if (staleError) throw new Error("Could not recover interrupted deliveries");
  const tables = [
    "apartments",
    "units",
    "tenants",
    "tenancies",
    "vacancies",
    "rent_records",
    "payments",
    "settings",
    "notification_log",
  ] as const;
  const raw: Record<string, unknown[]> = { audit_log: [] };
  await Promise.all(
    tables.map(async (table) => {
      const values: unknown[] = [];
      for (let start = 0; ; start += 1000) {
        const { data, error } = await db
          .from(table)
          .select("*")
          .order("id")
          .range(start, start + 999);
        if (error) throw new Error(`Could not read ${table}`);
        values.push(...data);
        if (data.length < 1000) break;
      }
      raw[table] = values;
    }),
  );
  const data: Data = { ...emptyData, ...raw };
  const settings = data.settings[0] ?? defaultSettings;
  if (!test) {
    const utilities = [];
    for (let start = 0; ; start += 1000) {
      const response = await db.from("utility_bills").select("*").order("id").range(start, start + 999);
      if (response.error) throw new Error("Could not read utility bills for monthly bill reminders");
      utilities.push(...response.data);
      if (response.data.length < 1000) break;
    }
    data.utility_bills = utilities;
  }
  const today = istToday();
  const tenants = !test && settings.tenant_reminders_enabled
    ? await runTenantReminders(db, data, today, Math.min(deadline, Date.now() + 30000)) : undefined;
  const subjects = alertSubjects(data, settings, today);
  let sent = 0,
    failed = 0,
    skipped = 0;
  const channels = [
    settings.email_enabled ? "email" : "",
    settings.push_enabled ? "push" : "",
    settings.telegram_enabled ? "telegram" : "",
  ].filter(Boolean);
  for (const channel of channels) {
    if (tenants && Date.now() + 20000 > deadline) { skipped++; continue; }
    const due = test
      ? [
          {
            key: "test",
            text: "Bhara test alert. Your reminders are connected. No tenant has been contacted.",
            repeatDays: 1,
            repeat: false,
          },
        ]
      : dueSubjects(subjects, data.notification_log, channel, today);
    if (!due.length) {
      skipped++;
      continue;
    }
    const key = test
      ? `test:${channel}:${new Date().toISOString().slice(0, 13)}`
      : `daily:${channel}:${today}`;
    const retry = due.some((s) => {
      const last = data.notification_log
        .filter((l) => l.channel === channel && l.subject_keys.includes(s.key))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      return last?.status === "failed" && last.attempts === 1;
    });
    const { data: id, error: claimError } = await db.rpc("claim_notification", {
      p_key: key,
      p_channel: channel,
      p_subjects: due.map((s) => s.key),
      p_attempts: retry ? 2 : 1,
    });
    if (claimError) throw new Error("Could not claim notification delivery");
    if (!id) {
      skipped++;
      continue;
    }
    let update: Partial<NotificationLog>;
    try {
      await deliver(
        channel,
        due.map((s) => s.text).join("\n\n"),
        settings,
        db,
        key,
      );
      update = {
        status: "sent",
        sent_at: new Date().toISOString(),
        error: null,
      };
      sent++;
    } catch (e) {
      failed++;
      const message = e instanceof Error ? e.message : "";
      update = {
        status: "failed",
        error: channel === "email" ? emailFailureMessage(e) :
          /^(Set |Install |Enable |Unsupported |Push failed |Push provider |Provider returned |Telegram rejected |Cannot read |[A-Z_]+ is not configured)/.test(
            message,
          )
            ? message
            : "Delivery failed. Check provider settings and credentials.",
      };
    }
    const { error: logError } = await db
      .from("notification_log")
      .update(update)
      .eq("id", id);
    if (logError) throw new Error("Delivery result could not be recorded");
  }
  return { sent, failed, skipped, ...(tenants ? { tenants } : {}) };
}
