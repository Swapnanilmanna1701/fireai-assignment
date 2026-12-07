import { createClient } from "@supabase/supabase-js";
import type { Data } from "./types";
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
  return result as Data;
}
export async function rpc(name: string, args: Record<string, unknown>) {
  if (!navigator.onLine)
    throw new Error("No connection. Reconnect before saving.");
  if (!supabase) throw new Error("Connect Supabase to save your records.");
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}
