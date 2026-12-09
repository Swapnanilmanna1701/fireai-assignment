import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { emptyData, type Data } from "./types";
import { istToday, monthOf, shiftMonth } from "./rules";
import { dateSchema } from "./validation";

export const billRequestSchema = z.strictObject({
  unitId: z.uuid(),
  month: dateSchema.refine((value) => value.endsWith("-01") && value >= "2000-01-01" && value <= monthOf(istToday())),
});
export class BillError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function readBill(client: SupabaseClient, unitId: string, month: string): Promise<Data> {
  const unit = await client.from("units").select("*").eq("id", unitId).maybeSingle();
  if (unit.error) throw new Error("Could not read unit");
  if (!unit.data) throw new BillError(404, "This flat no longer exists or is unavailable.");
  const apartment = await client.from("apartments").select("*").eq("id", unit.data.apartment_id).single();
  if (apartment.error) throw new Error("Could not read apartment");
  const data: Data = { ...emptyData, units: [unit.data], apartments: [apartment.data] };
  await Promise.all((["tenancies", "tenants", "rent_records", "payments", "utility_bills"] as const).map(async (table) => {
    const records = [];
    for (let start = 0; ; start += 1000) {
      let query = client.from(table).select(table === "tenants" ? "*,tenancies!inner(unit_id)"
        : table === "payments" ? "*,rent_records!inner(unit_id,month)" : "*");
      if (table === "tenants") query = query.eq("tenancies.unit_id", unitId);
      else if (table === "payments") query = query.eq("rent_records.unit_id", unitId).eq("rent_records.month", month);
      else query = query.eq("unit_id", unitId);
      if (table === "rent_records") query = query.eq("month", month);
      if (table === "utility_bills") query = query.eq("month", shiftMonth(month, -1));
      const result = await query.order("id").range(start, start + 999);
      if (result.error || !result.data) throw new Error(`Could not read ${table}`);
      records.push(...result.data);
      if (result.data.length < 1000) break;
    }
    Object.assign(data, { [table]: records });
  }));
  return data;
}

