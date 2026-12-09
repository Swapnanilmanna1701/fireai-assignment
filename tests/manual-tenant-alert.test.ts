import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { reminderData } from "./fixtures/tenant-reminder";

const state = vi.hoisted(() => ({ send: vi.fn(), service: vi.fn() }));
vi.mock("../src/lib/notifications", () => ({ sendEmail: state.send }));
vi.mock("../src/lib/daily-job", () => ({ serviceClient: state.service }));
import { readBill, sendManualTenantAlert } from "../src/lib/manual-tenant-alert";

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let failTable = "";
let failReceipt = false;
const db = {
  rpc: vi.fn(async (name: string, args?: Row) => {
    if (name === "ensure_rents") return { error: null };
    if (tables.notification_log.some((row) => row.alert_key === args?.p_key)) return { data: null };
    const id = String(tables.notification_log.length + 1);
    tables.notification_log.push({ id, alert_key: args?.p_key, subject_keys: args?.p_subjects, status: "sending", attempts: 1 });
    return { data: id };
  }),
  from: (table: string) => {
    const filters: [string, unknown][] = [];
    let changes: Row | undefined;
    let range = [0, Infinity];
    let single = false;
    const execute = () => {
      if (failTable === table || (failReceipt && changes?.status === "sent")) return { error: { message: "private database error" }, data: null };
      const rows = (tables[table] ?? []).filter((row) => filters.every(([key, value]) => {
        if (key === "tenancies.unit_id") return tables.tenancies.some((tenancy) => tenancy.tenant_id === row.id && tenancy.unit_id === value);
        if (key.startsWith("rent_records.")) return tables.rent_records.some((rent) => rent.id === row.rent_record_id && rent[key.split(".")[1]] === value);
        return row[key] === value;
      })).slice(range[0], range[1] + 1);
      if (changes) rows.forEach((row) => Object.assign(row, changes));
      return { data: single ? rows[0] ?? null : rows, error: null };
    };
    const query = {
      select: () => query, order: () => query,
      eq: (key: string, value: unknown) => { filters.push([key, value]); return query; },
      range: (start: number, end: number) => { range = [start, end]; return query; },
      update: (value: Row) => { changes = value; return query; },
      single: () => { single = true; return query; },
      maybeSingle: () => { single = true; return query; },
      then: (resolve: (value: ReturnType<typeof execute>) => unknown) => Promise.resolve(execute()).then(resolve),
    };
    return query;
  },
};
const send = (month = "2026-01-01") => sendManualTenantAlert(db as unknown as SupabaseClient, "u", month);
beforeEach(() => {
  vi.stubEnv("DEMO_PAYMENTS_ENABLED", "false");
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-02-03T04:00:00Z"));
  tables = reminderData() as unknown as typeof tables;
  failTable = ""; failReceipt = false;
  state.send.mockReset().mockResolvedValue("email-receipt");
  state.service.mockReset().mockReturnValue(db);
  db.rpc.mockClear();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

it("allows the public checkout to read a bill without generating rents or writing records", async () => {
  const before = structuredClone(tables);
  await readBill(db as unknown as SupabaseClient, "u", "2026-01-01");
  expect(db.rpc).not.toHaveBeenCalled(); expect(tables).toEqual(before);
});
it("includes a signed test link in manually sent emails when enabled", async () => {
  vi.stubEnv("DEMO_PAYMENTS_ENABLED", "true");
  vi.stubEnv("DEMO_PAYMENT_SECRET", "manual-email-test-secret-at-least-32-characters");
  vi.stubEnv("DEMO_PAYMENT_BASE_URL", "https://bhara.example.test");
  const unitId = "11111111-1111-4111-8111-111111111111";
  const tenantId = "22222222-2222-4222-8222-222222222222";
  tables.units[0].id = unitId; tables.tenants[0].id = tenantId;
  tables.tenancies[0].tenant_id = tenantId;
  for (const row of [...tables.tenancies, ...tables.rent_records, ...tables.utility_bills]) row.unit_id = unitId;
  await sendManualTenantAlert(db as unknown as SupabaseClient, unitId, "2026-01-01");
  expect(state.send.mock.calls[0][2]).toContain("Open test checkout: https://bhara.example.test/pay#");
  expect(state.send.mock.calls[0][2]).toContain("no real payment");
  const html = state.send.mock.calls[0][4];
  expect(html).toContain(">Pay bill (test)</a>");
  expect(state.send.mock.calls[0][2]).toContain(html.match(/href="([^"]+)"/)[1]);
});

it("sends the selected historical month with fresh payments and prior-month utilities even with automatic reminders off", async () => {
  tables.settings[0].tenant_reminders_enabled = false;
  tables.tenants[0].reminder_email = false;
  tables.tenants[0].email = "updated@example.test";
  tables.payments = [{ id: "p", rent_record_id: "r", amount: 4000, voided_at: null }];
  tables.utility_bills[1].paid_on = "2026-01-20";
  tables.utility_bills.push({ ...tables.utility_bills[0], id: "other-month", month: "2026-01-01", amount: 99999 });
  await send();
  const [recipient, subject, text] = state.send.mock.calls[0];
  expect(recipient).toBe("updated@example.test");
  expect(subject).toContain("January 2026");
  for (const part of ["January 2026 (base rent)", "December 2025 (electricity and water)", "Base rent: ₹10,000", "Electricity: ₹895.01", "Water: ₹250.50", "Total bill: ₹11,145.51", "Payments received: ₹4,250.50", "Outstanding balance: ₹6,895.01"]) expect(text).toContain(part);
  expect(tables.notification_log[0]).toMatchObject({ status: "sent", recipient_unit_id: "u", recipient_tenant_id: "t", billing_month: "2026-01-01", provider_message_id: "email-receipt" });
  expect(tables.notification_log[0].subject_keys).toEqual(["manual-tenant-bill:u:2026-01-01:t"]);
});
it("allows a manual alert before the fifth without calling it overdue", async () => {
  vi.setSystemTime(new Date("2026-01-03T04:00:00Z"));
  await send();
  expect(state.send.mock.calls[0][2]).toContain("is due on 2026-01-05");
});
it.each(["paid", "missing utility", "missing email", "invalid email", "ambiguous", "deleted", "read failure"])("does not send or claim for %s", async (scenario) => {
  if (scenario === "paid") {
    tables.payments = [{ id: "p", rent_record_id: "r", amount: 10000, voided_at: null }];
    tables.utility_bills.forEach((bill) => bill.paid_on = "2026-01-20");
  }
  if (scenario === "missing utility") tables.utility_bills.pop();
  if (scenario === "missing email") tables.tenants[0].email = null;
  if (scenario === "invalid email") tables.tenants[0].email = "bad@";
  if (scenario === "ambiguous") {
    tables.tenancies.push({ ...tables.tenancies[0], id: "te2", tenant_id: "other" });
    tables.rent_records.push({ ...tables.rent_records[0], id: "r2", tenancy_id: "te2" });
  }
  if (scenario === "deleted") tables.units = [];
  if (scenario === "read failure") failTable = "utility_bills";
  await expect(send()).rejects.toThrow();
  expect(state.send).not.toHaveBeenCalled();
  expect(state.service).not.toHaveBeenCalled();
});
it("reads all payment pages and ignores voided and other-month payments", async () => {
  tables.payments = Array.from({ length: 1001 }, (_, id) => ({ id: String(id), rent_record_id: "r", amount: 1, voided_at: null }));
  tables.payments.push({ id: "voided", rent_record_id: "r", amount: 99999, voided_at: "2026-01-25" });
  tables.rent_records.push({ ...tables.rent_records[0], id: "other", month: "2026-02-01" });
  tables.payments.push({ id: "other", rent_record_id: "other", amount: 99999, voided_at: null });
  await send();
  expect(state.send.mock.calls[0][2]).toContain("Outstanding balance: ₹10,144.51");
});
it("prevents concurrent and repeated sends but recalculates when the bill changes", async () => {
  const results = await Promise.allSettled([send(), send()]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(state.send).toHaveBeenCalledTimes(1);
  expect(await send()).toEqual({ alreadySent: true });
  tables.payments = [{ id: "p", rent_record_id: "r", amount: 1000, voided_at: null }];
  await send();
  expect(state.send).toHaveBeenCalledTimes(2);
  expect(state.send.mock.calls[1][2]).toContain("Outstanding balance: ₹10,145.51");
  tables.tenants[0].email = "edited@example.test";
  await send();
  expect(state.send).toHaveBeenCalledTimes(3);
  expect(state.send.mock.calls[2][0]).toBe("edited@example.test");
});
it("sanitizes provider failures and reserves retries atomically", async () => {
  state.send.mockRejectedValueOnce(new Error("secret-password"));
  await expect(send()).rejects.toThrow("Email submission could not be confirmed");
  expect(tables.notification_log[0].status).toBe("failed");
  expect(tables.notification_log[0].error).not.toContain("secret-password");
  await Promise.allSettled([send(), send()]);
  expect(state.send).toHaveBeenCalledTimes(2);
  expect(tables.notification_log[0]).toMatchObject({ attempts: 2, status: "sent" });
  expect(state.send.mock.calls[0][3]).toBe(state.send.mock.calls[1][3]);
});
it("keeps an accepted email reserved when saving its receipt fails", async () => {
  failReceipt = true;
  expect(await send()).toMatchObject({ warning: expect.stringContaining("Do not resend") });
  expect(tables.notification_log[0].status).toBe("sending");
  await expect(send()).rejects.toThrow("already being processed");
  expect(state.send).toHaveBeenCalledTimes(1);
});
it("returns and records a safe SMTP diagnosis without retrying automatically", async () => {
  state.send.mockRejectedValueOnce(Object.assign(new Error("private-password"), { code: "EAUTH" }));
  await expect(send()).rejects.toMatchObject({ status: 502, message: expect.stringContaining("SMTP authentication failed (EAUTH)") });
  expect(tables.notification_log[0]).toMatchObject({ status: "failed", error: expect.stringContaining("SMTP authentication failed (EAUTH)") });
  expect(tables.notification_log[0].error).not.toContain("private-password");
  expect(state.send).toHaveBeenCalledTimes(1);
});
