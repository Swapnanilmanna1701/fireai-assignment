import { afterEach, beforeEach, expect, it, vi } from "vitest";

const request = vi.hoisted(() => vi.fn());
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ rpc: request }) }));
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  vi.stubGlobal("navigator", { onLine: true });
  request.mockReset();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("explains the missing apartment migration without changing other RPC errors", async () => {
  const { rpc } = await import("../src/lib/supabase");
  request.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Function not in schema cache" } });
  await expect(rpc("create_apartment", { p_name: "Example" })).rejects.toThrow("Run 004_apartments.sql");
  await expect(rpc("import_tenants", { p_rows: [] })).rejects.toThrow("Run 005_tenant_import.sql");
  for (const name of ["save_utility_bill", "set_utility_payment", "save_electricity_rate"])
    await expect(rpc(name, {})).rejects.toThrow("Run 006_utility_bills.sql");
  await expect(rpc("create_unit", {})).rejects.toThrow("Function not in schema cache");
  request.mockResolvedValue({ data: null, error: { code: "23505", message: "An apartment with this name already exists" } });
  await expect(rpc("create_apartment", { p_name: "Example" })).rejects.toThrow("already exists");
});

it("returns the apartment ID after a successful creation", async () => {
  const { rpc } = await import("../src/lib/supabase");
  request.mockResolvedValue({ data: "apartment-id", error: null });
  await expect(rpc("create_apartment", { p_name: "Example" })).resolves.toBe("apartment-id");
  expect(request).toHaveBeenCalledExactlyOnceWith("create_apartment", { p_name: "Example" });
});
