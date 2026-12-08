import { beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ authorize: vi.fn(), send: vi.fn() }));
vi.mock("../src/lib/server-auth", () => ({ authorizeRequest: state.authorize }));
vi.mock("../src/lib/manual-tenant-alert", async (original) => ({ ...await original<typeof import("../src/lib/manual-tenant-alert")>(), sendManualTenantAlert: state.send }));
import { AccessError } from "../src/lib/auth";
import { ManualAlertError } from "../src/lib/manual-tenant-alert";
import { OPTIONS, POST } from "../src/app/api/alerts/tenant/route";
const unitId = "11111111-1111-4111-8111-111111111111";
function request(body: unknown = { unitId, month: "2026-01-01" }) {
  return new Request("https://example.test/api/alerts/tenant", { method: "POST", headers: { "Content-Type": "application/json", Origin: "capacitor://localhost" }, body: JSON.stringify(body) });
}
beforeEach(() => {
  state.authorize.mockReset().mockResolvedValue({ client: "verified-client" });
  state.send.mockReset().mockResolvedValue({ alreadySent: false });
});
it("requires authentication before reading inputs or doing privileged work", async () => {
  state.authorize.mockRejectedValue(new AccessError(401, "Sign in again"));
  const response = await POST(request());
  expect(response.status).toBe(401);
  expect(state.send).not.toHaveBeenCalled();
});
it.each([
  { unitId: "invalid", month: "2026-01-01" },
  { unitId, month: "2026-02-30" },
  { unitId, month: "2026-01-02" },
  { unitId, month: "9999-01-01" },
  { unitId, month: "2026-01-01", email: "attacker@example.test" },
  { unitId, month: "2026-01-01", due: 1 }, null,
])("rejects invalid input and browser-supplied recipients/totals: %j", async (body) => {
  expect((await POST(request(body))).status).toBe(400);
  expect(state.send).not.toHaveBeenCalled();
});
it("uses the authenticated client and supports the mobile origin without caching", async () => {
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("access-control-allow-origin")).toBe("capacitor://localhost");
  expect(state.send).toHaveBeenCalledWith("verified-client", unitId, "2026-01-01");
  expect((await OPTIONS(request())).status).toBe(204);
  expect((await OPTIONS(new Request("https://example.test", { headers: { Origin: "https://untrusted.test" } }))).headers.get("access-control-allow-origin")).toBeNull();
});
it("reports actionable bill errors and hides unexpected internal failures", async () => {
  state.send.mockRejectedValueOnce(new ManualAlertError(409, "There is no unpaid bill"));
  const stale = await POST(request());
  expect(stale.status).toBe(409);
  expect(await stale.json()).toEqual({ error: "There is no unpaid bill" });
  state.send.mockRejectedValueOnce(new Error("secret credential"));
  const failed = await POST(request());
  expect(failed.status).toBe(500);
  expect(await failed.text()).not.toContain("secret credential");
});
