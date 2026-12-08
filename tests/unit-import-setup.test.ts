import { afterEach, beforeEach, expect, it, vi } from "vitest";
const client = vi.hoisted(() => ({ from: vi.fn(), select: vi.fn(), limit: vi.fn(), rpc: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => client }));
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-key");
  vi.stubGlobal("navigator", { onLine: true });
  client.from.mockReturnValue(client);
  client.select.mockReturnValue(client);
  client.limit.mockResolvedValue({ error: null });
  client.rpc.mockResolvedValue({ data: [{ ok: true }], error: null });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it("blocks the five-column import when the database would discard headcounts", async () => {
  client.limit.mockResolvedValue({ error: { code: "42703", message: "Missing column" } });
  const { rpc } = await import("../src/lib/supabase");
  await expect(rpc("import_units", { p_rows: [{ resident_count: 2 }] })).rejects.toThrow("008_unit_resident_count.sql");
  expect(client.rpc).not.toHaveBeenCalled();
});
it("checks storage even for a zero headcount and forwards the original rows", async () => {
  const { rpc } = await import("../src/lib/supabase");
  const args = { p_rows: [{ resident_count: 0, allotted_rent: 13000 }] };
  await rpc("import_units", args);
  expect(client.select).toHaveBeenCalledWith("resident_count");
  expect(client.rpc).toHaveBeenCalledWith("import_units", args);
});
it("preserves legacy imports without requiring new storage", async () => {
  const { rpc } = await import("../src/lib/supabase");
  await rpc("import_units", { p_rows: [{ allotted_rent: 13000 }] });
  expect(client.from).not.toHaveBeenCalled();
  expect(client.rpc).toHaveBeenCalledOnce();
});
it("does not import when the setup check fails to connect", async () => {
  client.limit.mockResolvedValue({ error: { message: "Connection failed" } });
  const { rpc } = await import("../src/lib/supabase");
  await expect(rpc("import_units", { p_rows: [{ resident_count: 2 }] })).rejects.toThrow("Connection failed");
  expect(client.rpc).not.toHaveBeenCalled();
});
it("explains the missing apartment deletion migration", async () => {
  client.rpc.mockResolvedValue({ error: { code: "PGRST202" } });
  const { rpc } = await import("../src/lib/supabase");
  await expect(rpc("delete_apartment", { p_apartment: "test", p_confirm_name: "Example" })).rejects.toThrow("009_delete_apartment.sql");
});
it("requires the tenant sheet migration instead of discarding contact fields", async () => {
  client.rpc.mockResolvedValue({ error: { code: "PGRST202" } });
  const { rpc } = await import("../src/lib/supabase");
  await expect(rpc("sync_tenants", { p_rows: [] })).rejects.toThrow("010_tenant_sheet_sync.sql");
});
it("explains how to enable move-in date editing", async () => {
  client.rpc.mockResolvedValue({ error: { code: "PGRST202" } });
  const { rpc } = await import("../src/lib/supabase");
  await expect(rpc("edit_move_in_date", {})).rejects.toThrow("011_edit_move_in_date.sql");
});
