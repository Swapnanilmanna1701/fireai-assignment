import { createClient } from "@supabase/supabase-js";
import { runDaily } from "@/lib/daily-job";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
function cors(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") ?? "";
  return [
    "capacitor://localhost",
    "http://localhost",
    "https://localhost",
  ].includes(origin)
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        Vary: "Origin",
      }
    : {};
}
export async function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: cors(request) });
}
export async function POST(request: Request) {
  const headers = cors(request);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key)
    return Response.json(
      { error: "Database is not configured" },
      { status: 503, headers },
    );
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token)
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  const db = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user },
    error,
  } = await db.auth.getUser(token);
  if (error || !user)
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  const { data: member, error: memberError } = await db.rpc("is_member");
  if (memberError || !member)
    return Response.json({ error: "Forbidden" }, { status: 403, headers });
  try {
    return Response.json(await runDaily(true), { headers });
  } catch {
    return Response.json(
      { error: "Could not send test alerts. Check server configuration." },
      { status: 500, headers },
    );
  }
}
