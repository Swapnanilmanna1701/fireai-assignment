import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { reminderData } from "./fixtures/tenant-reminder";
const mocks = vi.hoisted(() => ({ load: vi.fn(), deliver: vi.fn() }));
vi.mock("../src/lib/manual-tenant-alert", () => ({ loadBill: mocks.load }));
vi.mock("../src/lib/tenant-delivery", () => ({ deliverTenantReminder: mocks.deliver }));
vi.mock("../src/lib/daily-job", () => ({ serviceClient: vi.fn() }));
import { runScheduledEmails } from "../src/lib/scheduled-email-job";
type Row = Record<string, unknown>;
let jobs: Row[], logs: Row[], failReceipt: boolean;
const db = {
  rpc: vi.fn(async (name: string, args?: Row) => {
    if (name === "claim_scheduled_tenant_email") {
      const job = jobs.find((job) => job.status === "pending" && String(job.scheduled_at) <= new Date().toISOString());
      if (job) job.status = "sending";
      return { data: job ? [{ ...job }] : [], error: null };
    }
    if (logs.some((log) => log.alert_key === args?.p_key)) return { data: null };
    const id = String(logs.length + 1); logs.push({ id, alert_key: args?.p_key, status: "sending" });
    return { data: id };
  }),
  from: (table: string) => {
    let values: Row = {}; const filters: [string, unknown][] = [];
    const query = {
      update: (changes: Row) => { values = changes; return query; },
      eq: (key: string, value: unknown) => { filters.push([key, value]); return query; },
      then: (resolve: (result: { error: null | object }) => unknown) => {
        if (failReceipt && table === "notification_log" && values.status === "sent") return Promise.resolve({ error: {} }).then(resolve);
        (table === "notification_log" ? logs : jobs).filter((row) => filters.every(([key, value]) => row[key] === value)).forEach((row) => Object.assign(row, values));
        return Promise.resolve({ error: null }).then(resolve);
      },
    }; return query;
  },
};
const run = () => runScheduledEmails(db as unknown as SupabaseClient);
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-01-06T04:00:00.000Z"));
  jobs = [{ id: "job1", batch_id: "batch", unit_id: "u", tenant_id: "t", billing_month: "2026-01-01", scheduled_at: "2026-01-06T04:00:00.000Z", status: "pending" }];
  logs = []; failReceipt = false;
  mocks.load.mockReset().mockImplementation(async () => reminderData());
  mocks.deliver.mockReset().mockResolvedValue("receipt"); db.rpc.mockClear();
});
afterEach(() => vi.useRealTimers());
it("submits at the due time and does not duplicate emails across concurrent or repeated runs", async () => {
  const results = await Promise.all([run(), run()]);
  expect(results.reduce((sum, item) => sum + item.sent, 0)).toBe(1);
  expect(mocks.deliver).toHaveBeenCalledTimes(1);
  expect(mocks.deliver.mock.calls[0][2]).toBe("scheduled-email:job1");
  expect(jobs[0].status).toBe("sent");
  expect(logs[0]).toMatchObject({ status: "sent", recipient_tenant_id: "t", billing_month: "2026-01-01", provider_message_id: "receipt" });
  await run(); expect(mocks.deliver).toHaveBeenCalledTimes(1);
});
it.each(["future", "cancelled"])("leaves %s jobs unsent", async (scenario) => {
  if (scenario === "future") jobs[0].scheduled_at = "2026-01-06T04:01:00.000Z";
  else jobs[0].status = "cancelled";
  expect(await run()).toEqual({ sent: 0, failed: 0, skipped: 0 });
  expect(mocks.deliver).not.toHaveBeenCalled();
});
it.each(["paid", "incomplete", "disabled", "changed tenant", "invalid email", "not overdue"])("rechecks and skips %s bills", async (scenario) => {
  const data = reminderData();
  if (scenario === "paid") { data.rent_records[0].amount_due = 0; data.utility_bills.forEach((bill) => bill.amount = 0); }
  if (scenario === "incomplete") data.utility_bills.pop();
  if (scenario === "disabled") data.tenants[0].reminder_email = false;
  if (scenario === "changed tenant") jobs[0].tenant_id = "old";
  if (scenario === "invalid email") data.tenants[0].email = "bad@";
  if (scenario === "not overdue") { vi.setSystemTime(new Date("2026-01-05T04:00:00Z")); jobs[0].scheduled_at = "2026-01-05T04:00:00.000Z"; }
  mocks.load.mockResolvedValue(data);
  expect((await run()).skipped).toBe(1);
  expect(jobs[0].status).toBe("skipped"); expect(mocks.deliver).not.toHaveBeenCalled();
});
it("uses the scheduled historical month and refreshes payments at dispatch", async () => {
  vi.setSystemTime(new Date("2026-02-06T04:00:00Z"));
  const data = reminderData(); data.rent_records[0].amount_due = 8000;
  mocks.load.mockResolvedValue(data);
  await run(); expect(mocks.load).toHaveBeenCalledWith(db, "u", "2026-01-01");
  expect(mocks.deliver.mock.calls[0][1].baseRent).toBe(8000);
});
it("records safe failures without automatically retrying an uncertain submission", async () => {
  mocks.deliver.mockRejectedValue(Object.assign(new Error("private credentials"), { code: "EAUTH" }));
  expect((await run()).failed).toBe(1);
  expect(jobs[0].error).toContain("EAUTH"); expect(jobs[0].error).not.toContain("private credentials");
  await run(); expect(mocks.deliver).toHaveBeenCalledTimes(1);
});
it("keeps accepted email sent if saving the provider receipt fails", async () => {
  failReceipt = true;
  expect((await run()).sent).toBe(1); expect(jobs[0].status).toBe("sent");
  expect(jobs[0].error).toContain("Do not resend");
  await run(); expect(mocks.deliver).toHaveBeenCalledTimes(1);
});
it("leaves work pending when the execution budget is exhausted", async () => {
  await runScheduledEmails(db as unknown as SupabaseClient, Date.now() + 10000);
  expect(jobs[0].status).toBe("pending"); expect(mocks.deliver).not.toHaveBeenCalled();
});
