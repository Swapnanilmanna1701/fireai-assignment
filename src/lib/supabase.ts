import { createClient } from "@supabase/supabase-js";
import type { Data, UtilityBill } from "./types";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const supabase =
  url && key
    ? createClient(url, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : null;
export async function loadData(): Promise<Data> {
  if (!supabase) throw new Error("Connect Supabase first");
  const { error } = await supabase.rpc("ensure_rents");
  if (error) throw new Error(error.message);
  const tables = [
    "apartments",
    "units",
    "tenants",
    "tenancies",
    "vacancies",
    "rent_records",
    "payments",
    "settings",
    "notification_log",
    "audit_log",
  ] as const;
  const result: Record<string, unknown[]> = {};
  await Promise.all(
    tables.map(async (table) => {
      const rows: unknown[] = [];
      let start = 0;
      for (;;) {
        const response = await supabase!
          .from(table)
          .select("*")
          .order("id")
          .range(start, start + 999);
        if (response.error) throw new Error(response.error.message);
        rows.push(...response.data);
        if (response.data.length < 1000) break;
        start += 1000;
      }
      result[table] = rows;
    }),
  );
  // Keep the rental workspace usable if utility setup is missing, but never label its totals final.
  let utility_bills: UtilityBill[] = [];
  let utility_bills_error: string | undefined;
  try { utility_bills = await loadUtilityBills(); }
  catch (error) { utility_bills_error = error instanceof Error ? error.message : "Could not load utility bills. Refresh to retry."; }
  return { ...result, utility_bills, utility_bills_error } as Data;
}
export async function loadUtilityBills(month?: string): Promise<UtilityBill[]> {
  if (!supabase) throw new Error("Connect Supabase first");
  const rows: UtilityBill[] = [];
  for (let start = 0; ; start += 1000) {
    let query = supabase.from("utility_bills").select("*");
    if (month) query = query.eq("month", month);
    const response = await query.order("id").range(start, start + 999);
    if (response.error) {
      if (["42P01", "PGRST205"].includes(response.error.code))
        throw new Error("Utility bills need database setup. Run 006_utility_bills.sql in your Supabase SQL Editor, then refresh.");
      throw new Error("Could not load utility bills. Check your connection and refresh. Previously loaded bills may be out of date.");
    }
    rows.push(...response.data);
    if (response.data.length < 1000) return rows;
  }
}
export async function rpc(name: string, args: Record<string, unknown>) {
  if (!navigator.onLine)
    throw new Error("No connection. Reconnect before saving.");
  if (!supabase) throw new Error("Connect Supabase to save your records.");
  // Older import RPCs silently discard extra fields; check storage before sending headcounts.
  if (name === "import_units" && Array.isArray(args.p_rows) && args.p_rows.some((row) => row.resident_count !== undefined)) {
    const { error } = await supabase.from("units").select("resident_count").limit(1);
    if (error?.code === "42703" || error?.code === "PGRST204")
      throw new Error("Unit sheet setup is incomplete. Run 008_unit_resident_count.sql in your Supabase SQL Editor, then try again.");
    if (error) throw new Error(error.message);
  }
  const { data, error } = await supabase.rpc(name, args);
  if (error?.code === "PGRST202" && name === "edit_move_in_date")
    throw new Error("Move-in date editing needs database setup. Run 011_edit_move_in_date.sql in your Supabase SQL Editor, then try again.");
  if (error?.code === "PGRST202" && name === "sync_tenants")
    throw new Error("Tenant sheet sync needs database setup. Run 010_tenant_sheet_sync.sql in your Supabase SQL Editor, then try again.");
  if (error?.code === "PGRST202" && name === "delete_apartment")
    throw new Error("Apartment deletion needs database setup. Run 009_delete_apartment.sql in your Supabase SQL Editor, then try again.");
  if (error?.code === "PGRST202" && name === "create_apartment")
    throw new Error("Apartment setup is incomplete. Run 004_apartments.sql in your Supabase SQL Editor, then try again.");
  if (error?.code === "PGRST202" && name === "import_tenants")
    throw new Error("Tenant import setup is incomplete. Run 005_tenant_import.sql in your Supabase SQL Editor, then try again.");
  if (error?.code === "PGRST202" && ["save_utility_bill", "set_utility_payment", "save_electricity_rate"].includes(name))
    throw new Error("Utility bills need database setup. Run 006_utility_bills.sql in your Supabase SQL Editor, then try again.");
  if (error?.code === "PGRST202" && ["save_tenant_reminder_contact", "save_tenant_reminder_settings"].includes(name))
    throw new Error("Tenant reminders need database setup. Run 007_tenant_reminders.sql in your Supabase SQL Editor, then try again.");
  if (error) throw new Error(error.message);
  return data;
}
