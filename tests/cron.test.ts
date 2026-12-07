import { afterEach, it, expect, vi } from "vitest";
import { GET } from "../src/app/api/cron/daily/route";
afterEach(() => vi.unstubAllEnvs());
it("refuses missing and incorrect secrets before touching the database", async () => {
  vi.stubEnv("CRON_SECRET", "test-secret");
  expect((await GET(new Request("https://test/api/cron/daily"))).status).toBe(
    401,
  );
  expect(
    (
      await GET(
        new Request("https://test/api/cron/daily", {
          headers: { Authorization: "Bearer incorrect" },
        }),
      )
    ).status,
  ).toBe(401);
});
it("fails closed when the cron secret is unconfigured", async () => {
  vi.stubEnv("CRON_SECRET", "");
  expect((await GET(new Request("https://test/api/cron/daily"))).status).toBe(
    503,
  );
});
