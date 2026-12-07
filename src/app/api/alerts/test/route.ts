import { authorizeRequest } from "@/lib/server-auth";
import { AccessError } from "@/lib/rbac";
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
  headers["Cache-Control"] = "no-store";
  try {
    await authorizeRequest(request, "notifications");
    return Response.json(await runDaily(true), { headers });
  } catch (error) {
    if (error instanceof AccessError)
      return Response.json(
        { error: error.message },
        { status: error.status, headers },
      );
    return Response.json(
      { error: "Could not send test alerts. Check server configuration." },
      { status: 500, headers },
    );
  }
}
