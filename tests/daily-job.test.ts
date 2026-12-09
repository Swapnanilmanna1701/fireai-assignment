import { afterEach, beforeEach, it, expect, vi } from "vitest";
const state = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  claims: new Set<string>(),
  deliver: vi.fn(),
  tenantDeliver: vi.fn(),
  failTable: "",
}));
vi.mock("../src/lib/notifications", () => ({ deliver: state.deliver }));
vi.mock("../src/lib/tenant-delivery", () => ({ deliverTenantReminder: state.tenantDeliver }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    rpc: async (name: string, args?: Record<string, unknown>) => {
      if (name === "ensure_rents") return { error: null };
      const key = String(args?.p_key);
      if (state.claims.has(key)) return { data: null, error: null };
      state.claims.add(key);
      const id = String(state.claims.size);
      state.tables.notification_log.push({
        id,
        alert_key: key,
        channel: args?.p_channel,
        subject_keys: args?.p_subjects,
        attempts: args?.p_attempts,
        status: "sending",
        created_at: new Date().toISOString(),
        sent_at: null,
        error: null,
      });
      return { data: id, error: null };
    },
    from: (table: string) => {
      let update: Record<string, unknown> = {};
      const query = {
        select: () => query,
        order: () => query,
        in: () => query,
        range: async () => ({ data: state.tables[table] ?? [], error: state.failTable === table ? { message: "read failed" } : null }),
        update: (values: Record<string, unknown>) => {
          update = values;
          return query;
        },
        eq: (key: string, value: unknown) => {
          if (key === "id") {
            Object.assign(
              state.tables[table].find((row) => row.id === value)!,
              update,
            );
            return { error: null };
          }
          return query;
        },
        lt: async () => ({ error: null }),
      };
      return query;
    },
  }),
}));
import { runDaily, serviceClient } from "../src/lib/daily-job";
import { runTenantReminders } from "../src/lib/tenant-reminder-job";
import { defaultSettings } from "../src/lib/types";
import { reminderData } from "./fixtures/tenant-reminder";
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-06T04:00:00Z"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key");
  state.claims.clear();
  state.deliver.mockReset();
  state.tenantDeliver.mockReset();
  state.failTable = "";
  state.tables = {
    apartments: [{ id: "a", name: "Test property" }],
    units: [{ id: "u", apartment_id: "a", flat_number: "T1" }],
    tenants: [{ id: "t", full_name: "Test resident" }],
    tenancies: [{ id: "tenancy", tenant_id: "t" }],
    vacancies: [],
    payments: [],
    rent_records: [
      {
        id: "r",
        unit_id: "u",
        tenancy_id: "tenancy",
        month: "2026-01-01",
        amount_due: 10000,
        due_date: "2026-01-05",
      },
    ],
    settings: [{ ...defaultSettings, notify_email: "owner@example.test" }],
    notification_log: [],
  };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
it("isolates channel failures, records results, and does not deliver twice on a rerun", async () => {
  state.deliver.mockImplementation(async (channel: string) => {
    if (channel === "email") throw new Error("Provider returned HTTP 503");
  });
  expect(await runDaily()).toEqual({ sent: 1, failed: 1, skipped: 0 });
  expect(state.tables.notification_log.map((l) => l.status)).toEqual([
    "failed",
    "sent",
  ]);
  expect(await runDaily()).toEqual({ sent: 0, failed: 0, skipped: 2 });
  expect(state.deliver).toHaveBeenCalledTimes(2);
});
it("retries the failed channel on the next day and leaves successful channels alone", async () => {
  state.deliver.mockImplementation(async (channel: string) => {
    if (channel === "email") throw new Error("Provider returned HTTP 503");
  });
  await runDaily();
  vi.setSystemTime(new Date("2026-01-07T04:00:00Z"));
  state.deliver.mockResolvedValue(undefined);
  expect(await runDaily()).toEqual({ sent: 1, failed: 0, skipped: 1 });
  expect(state.tables.notification_log.at(-1)).toMatchObject({
    channel: "email",
    attempts: 2,
    status: "sent",
  });
});

function enableTenantReminders() {
  state.tables = reminderData() as unknown as typeof state.tables;
  state.tables.settings[0].email_enabled = false;
  state.tables.settings[0].push_enabled = false;
  state.tenantDeliver.mockResolvedValue("provider-receipt");
}
it("never contacts tenants from the owner's test button, even when enabled", async () => {
  enableTenantReminders();
  state.tables.settings[0].email_enabled = true;
  await runDaily(true);
  expect(state.deliver).toHaveBeenCalledTimes(1);
  expect(state.tenantDeliver).not.toHaveBeenCalled();
});
it("records safe email diagnostics for owner tests and scheduled tenant reminders", async () => {
  const failure = Object.assign(new Error("private-password"), { code: "EAUTH" });
  state.deliver.mockRejectedValue(failure);
  await runDaily(true);
  expect(state.tables.notification_log.find((entry) => entry.channel === "email")?.error).toContain("SMTP authentication failed (EAUTH)");
  enableTenantReminders();
  state.tenantDeliver.mockImplementation(async (channel: string) => {
    if (channel === "tenant_email") throw failure;
    return "receipt";
  });
  await runDaily();
  const error = state.tables.notification_log.find((entry) => entry.channel === "tenant_email")?.error;
  expect(error).toContain("SMTP authentication failed (EAUTH)");
  expect(error).not.toContain("private-password");
});
it("records each tenant/channel receipt and prevents concurrent or later same-day duplicates", async () => {
  enableTenantReminders();
  await Promise.all([runDaily(), runDaily()]);
  expect(state.tenantDeliver).toHaveBeenCalledTimes(2);
  expect(state.tables.notification_log).toHaveLength(2);
  for (const entry of state.tables.notification_log) expect(entry).toMatchObject({ status: "sent", recipient_tenant_id: "t", recipient_unit_id: "u", billing_month: "2026-01-01", provider_message_id: "provider-receipt" });
  expect((await runDaily()).tenants).toMatchObject({ sent: 0, skipped: 2 });
});
it("isolates tenant channel failures and retries only the failed channel the next day", async () => {
  enableTenantReminders();
  state.tenantDeliver.mockImplementation(async (channel: string) => { if (channel === "tenant_whatsapp") throw new Error("secret provider response"); return "email-receipt"; });
  expect((await runDaily()).tenants).toMatchObject({ sent: 1, failed: 1 });
  expect(state.tables.notification_log.find((entry) => entry.status === "failed")?.error).not.toContain("secret");
  vi.setSystemTime(new Date("2026-01-07T04:00:00Z"));
  state.tenantDeliver.mockResolvedValue("wa-receipt");
  expect((await runDaily()).tenants).toMatchObject({ sent: 1, failed: 0, skipped: 1 });
  expect(state.tables.notification_log.at(-1)).toMatchObject({ channel: "tenant_whatsapp", attempts: 2, provider_message_id: "wa-receipt" });
});
it("fails closed when utility totals cannot be loaded", async () => {
  enableTenantReminders(); state.failTable = "utility_bills";
  await expect(runDaily()).rejects.toThrow("Could not read utility bills");
  expect(state.tenantDeliver).not.toHaveBeenCalled();
});
it("includes prior-month utilities in owner notices even when tenant reminders are disabled", async () => {
  state.tables = reminderData() as unknown as typeof state.tables;
  state.tables.settings[0].tenant_reminders_enabled = false;
  state.tables.settings[0].email_enabled = true;
  state.tables.settings[0].push_enabled = false;
  await runDaily();
  expect(state.tenantDeliver).not.toHaveBeenCalled();
  expect(state.deliver.mock.calls[0][1]).toContain("₹11,145.51");
  expect(state.deliver.mock.calls[0][1]).toContain("rent 2026-01, utilities 2025-12");
});
it("leaves work pending without claiming a delivery when the execution budget is exhausted", async () => {
  enableTenantReminders();
  const result = await runTenantReminders(serviceClient(), reminderData(), "2026-01-06", Date.now() + 15000);
  expect(result).toMatchObject({ sent: 0, failed: 0, pending: 2 });
  expect(state.claims.size).toBe(0);
  expect(state.tenantDeliver).not.toHaveBeenCalled();
});
it("skips disabled recipient channels without claiming them", async () => {
  enableTenantReminders();
  state.tables.tenants[0].reminder_email = false;
  state.tables.tenants[0].reminder_whatsapp = false;
  expect((await runDaily()).tenants).toMatchObject({ sent: 0, skipped: 2 });
  expect(state.claims.size).toBe(0);
  expect(state.tenantDeliver).not.toHaveBeenCalled();
});
it("does not send early, after full payment, or when tenant reminders are disabled", async () => {
  enableTenantReminders();
  vi.setSystemTime(new Date("2026-01-05T04:00:00Z"));
  await runDaily(); expect(state.tenantDeliver).not.toHaveBeenCalled();
  vi.setSystemTime(new Date("2026-01-06T04:00:00Z"));
  state.tables.rent_records[0].amount_due = 0;
  state.tables.utility_bills.forEach((bill) => { bill.paid_on = "2026-01-05"; });
  await runDaily(); expect(state.tenantDeliver).not.toHaveBeenCalled();
  state.tables.rent_records[0].amount_due = 10000;
  state.tables.settings[0].tenant_reminders_enabled = false;
  await runDaily(); expect(state.tenantDeliver).not.toHaveBeenCalled();
});

it("defers automatic email to the owner's pending schedule while retaining WhatsApp reminders", async () => {
  const data = reminderData();
  data.settings[0].email_scheduler_checked_at = new Date().toISOString();
  state.tables.scheduled_tenant_emails = [{ unit_id: "u", billing_month: "2026-01-01", status: "pending" }];
  const result = await runTenantReminders(serviceClient(), data, "2026-01-06", Date.now() + 30000);
  expect(result.sent).toBe(1);
  expect(state.tenantDeliver).toHaveBeenCalledTimes(1);
  expect(state.tenantDeliver.mock.calls[0][0]).toBe("tenant_whatsapp");
});
