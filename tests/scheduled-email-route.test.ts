import { afterEach, expect, it, vi } from "vitest";
const run = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/scheduled-email-job", () => ({ runScheduledEmails: run }));
import { GET } from "../src/app/api/cron/scheduled-emails/route";
afterEach(() => { vi.unstubAllEnvs(); run.mockReset(); });
it("checks cron authorization before accessing or sending queued emails", async () => {
  vi.stubEnv("CRON_SECRET", "");
  expect((await GET(new Request("https://test/api/cron/scheduled-emails"))).status).toBe(503);
  vi.stubEnv("CRON_SECRET", "private-secret");
  for (const authorization of ["", "Bearer wrong", "private-secret"])
    expect((await GET(new Request("https://test/api/cron/scheduled-emails", { headers: { authorization } }))).status).toBe(401);
  expect(run).not.toHaveBeenCalled();
  run.mockResolvedValue({ sent: 1, failed: 0, skipped: 0 });
  const response = await GET(new Request("https://test/api/cron/scheduled-emails", { headers: { authorization: "Bearer private-secret" } }));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ sent: 1, failed: 0, skipped: 0 });
});
it("does not expose server errors", async () => {
  vi.stubEnv("CRON_SECRET", "secret"); run.mockRejectedValue(new Error("private connection credentials"));
  const response = await GET(new Request("https://test/api/cron/scheduled-emails", { headers: { authorization: "Bearer secret" } }));
  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain("credentials");
});
