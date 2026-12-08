import { afterEach, beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ from: vi.fn(), select: vi.fn(), eq: vi.fn(), order: vi.fn(), range: vi.fn(), rpc: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => db }));
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  for (const fn of [db.from, db.select, db.eq, db.order]) fn.mockReset().mockReturnValue(db);
  db.range.mockReset();
  db.rpc.mockReset().mockResolvedValue({ error: null });
});
afterEach(() => vi.unstubAllEnvs());
it("loads all monthly bills, including more than the Supabase page limit", async () => {
  const { loadUtilityBills } = await import("../src/lib/supabase");
  db.range.mockResolvedValueOnce({ data: Array.from({ length: 1000 }, (_, i) => ({ id: String(i) })), error: null }).mockResolvedValueOnce({ data: [{ id: "1000" }], error: null });
  expect(await loadUtilityBills("2025-01-01")).toHaveLength(1001);
  expect(db.eq).toHaveBeenCalledWith("month", "2025-01-01");
  expect(db.range).toHaveBeenNthCalledWith(2, 1000, 1999);
});
it("explains missing utility setup and does not silently return empty bills on errors", async () => {
  const { loadUtilityBills } = await import("../src/lib/supabase");
  db.range.mockResolvedValue({ data: null, error: { code: "PGRST205" } });
  await expect(loadUtilityBills("2025-01-01")).rejects.toThrow("006_utility_bills.sql");
  db.range.mockResolvedValue({ data: null, error: { code: "42501" } });
  await expect(loadUtilityBills("2025-01-01")).rejects.toThrow("Could not load utility bills");
});
it("loads utility bills across all months for combined totals", async () => {
  const { loadUtilityBills } = await import("../src/lib/supabase");
  db.range.mockResolvedValue({ data: [], error: null });
  await loadUtilityBills();
  expect(db.eq).not.toHaveBeenCalled();
});
it("preserves access to rental records but explicitly marks utility totals unavailable on setup errors", async () => {
  const { loadData } = await import("../src/lib/supabase");
  for (let i = 0; i < 10; i++) db.range.mockResolvedValueOnce({ data: i === 1 ? [{ id: "u1" }] : [], error: null });
  db.range.mockResolvedValueOnce({ data: null, error: { code: "PGRST205" } });
  const data = await loadData();
  expect(data.units).toEqual([{ id: "u1" }]);
  expect(data.utility_bills).toEqual([]);
  expect(data.utility_bills_error).toContain("006_utility_bills.sql");
});
