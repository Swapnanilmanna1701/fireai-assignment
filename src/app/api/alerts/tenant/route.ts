import { authorizeRequest } from "@/lib/server-auth";
import { AccessError } from "@/lib/auth";
import { cors } from "@/lib/api-cors";
import { manualAlertSchema, ManualAlertError, sendManualTenantAlert } from "@/lib/manual-tenant-alert";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: cors(request) });
}
export async function POST(request: Request) {
  const headers = { ...cors(request), "Cache-Control": "no-store" };
  try {
    const { client } = await authorizeRequest(request);
    const input = manualAlertSchema.safeParse(await request.json().catch(() => null));
    if (!input.success) return Response.json({ error: "Choose a valid flat and a current or past billing month." }, { status: 400, headers });
    return Response.json(await sendManualTenantAlert(client, input.data.unitId, input.data.month), { headers });
  } catch (error) {
    if (error instanceof AccessError || error instanceof ManualAlertError)
      return Response.json({ error: error.message }, { status: error.status, headers });
    return Response.json({ error: "Could not send the email alert. Check database and server email configuration, then refresh." }, { status: 500, headers });
  }
}
