import { afterEach, beforeEach, it, expect, vi } from "vitest";
const state = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  claims: new Set<string>(),
  deliver: vi.fn(),
}));
vi.mock("../src/lib/notifications", () => ({ deliver: state.deliver }));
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
        range: async () => ({ data: state.tables[table] ?? [], error: null }),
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
import { runDaily } from "../src/lib/daily-job";
import { defaultSettings } from "../src/lib/types";
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-06T04:00:00Z"));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-key");
  state.claims.clear();
  state.deliver.mockReset();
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
