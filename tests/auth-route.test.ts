import { beforeEach, afterEach, it, expect, vi } from "vitest";
const state = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  runDaily: vi.fn(),
  createClient: vi.fn(),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: state.createClient }));
vi.mock("../src/lib/daily-job", () => ({ runDaily: state.runDaily }));
import { POST } from "../src/app/api/alerts/test/route";
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  state.createClient
    .mockReset()
    .mockReturnValue({ auth: { getUser: state.getUser }, rpc: state.rpc });
  state.getUser
    .mockReset()
    .mockResolvedValue({ data: { user: { id: "owner" } }, error: null });
  state.rpc.mockReset().mockResolvedValue({ data: "owner", error: null });
  state.runDaily
    .mockReset()
    .mockResolvedValue({ sent: 1, failed: 0, skipped: 0 });
});
afterEach(() => vi.unstubAllEnvs());
it.each([
  undefined,
  "",
  "Basic abc",
  "Bearer token extra",
  "Bearer " + "a".repeat(8193),
])(
  "rejects missing/malformed bearer headers without service access",
  async (header) => {
    const response = await POST(
      new Request("https://example.test/api/alerts/test", {
        method: "POST",
        headers: header ? { Authorization: header } : {},
      }),
    );
    expect(response.status).toBe(401);
    expect(state.createClient).not.toHaveBeenCalled();
    expect(state.runDaily).not.toHaveBeenCalled();
  },
);
it("rejects invalid JWTs and does not run privileged work", async () => {
  state.getUser.mockResolvedValueOnce({
    data: { user: null },
    error: { status: 401 },
  });
  const response = await POST(request());
  expect(response.status).toBe(401);
  expect(state.rpc).not.toHaveBeenCalled();
  expect(state.runDaily).not.toHaveBeenCalled();
});
it("rejects a valid admin token on the owner-only alert endpoint", async () => {
  state.rpc.mockResolvedValueOnce({ data: "admin", error: null });
  const response = await POST(request());
  expect(response.status).toBe(403);
  expect(state.runDaily).not.toHaveBeenCalled();
});
it("allows a verified owner and prevents response caching", async () => {
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(state.runDaily).toHaveBeenCalledWith(true);
  expect(state.createClient.mock.calls[0][2].global.headers.Authorization).toBe(
    "Bearer signed-user-token",
  );
});
it("fails closed on membership lookup errors", async () => {
  state.rpc.mockResolvedValueOnce({
    data: "owner",
    error: { code: "network" },
  });
  expect((await POST(request())).status).toBe(503);
  expect(state.runDaily).not.toHaveBeenCalled();
});
function request() {
  return new Request("https://example.test/api/alerts/test", {
    method: "POST",
    headers: { Authorization: "Bearer signed-user-token" },
  });
}
