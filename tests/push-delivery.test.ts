import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
const adapter = vi.hoisted(() => ({ setVapidDetails: vi.fn(), sendNotification: vi.fn() }));
vi.mock("node:module", () => ({ createRequire: () => () => adapter }));
import { deliver } from "../src/lib/notifications";
import { defaultSettings } from "../src/lib/types";

beforeEach(() => {
  adapter.sendNotification.mockReset().mockResolvedValue({});
  vi.stubEnv("VAPID_SUBJECT", "mailto:example@example.com");
  vi.stubEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY", "test-public");
  vi.stubEnv("VAPID_PRIVATE_KEY", "test-private");
});
afterEach(() => vi.unstubAllEnvs());

it("delivers to registered devices without consulting retired role grants", async () => {
  const subscriptions = ["account-one", "account-two"].map((user_id) => ({
    user_id,
    platform: "web",
    endpoint: `https://fcm.googleapis.com/fcm/send/${user_id}`,
    subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/${user_id}` },
  }));
  const from = vi.fn((table: string) => {
    if (table !== "push_subscriptions") throw new Error("Unexpected role lookup");
    return { select: vi.fn().mockResolvedValue({ data: subscriptions, error: null }) };
  });
  await deliver("push", "Rental update", defaultSettings, { from } as unknown as SupabaseClient, "test");
  expect(from).toHaveBeenCalledExactlyOnceWith("push_subscriptions");
  expect(adapter.sendNotification).toHaveBeenCalledTimes(2);
  expect(adapter.sendNotification.mock.calls.map((call) => call[0])).toEqual(subscriptions.map((sub) => sub.subscription));
});

it("fails safely when subscriptions cannot be read", async () => {
  const from = vi.fn().mockReturnValue({ select: vi.fn().mockResolvedValue({ data: null, error: { message: "private database details" } }) });
  await expect(deliver("push", "Rental update", defaultSettings, { from } as unknown as SupabaseClient, "test")).rejects.toThrow("Cannot read push subscriptions");
  expect(adapter.sendNotification).not.toHaveBeenCalled();
});
