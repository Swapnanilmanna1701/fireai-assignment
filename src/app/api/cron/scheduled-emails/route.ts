import { createHash, timingSafeEqual } from "node:crypto";
import { runScheduledEmails } from "@/lib/scheduled-email-job";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const headers = { "Cache-Control": "no-store" };
  if (!secret) return Response.json({ error: "Scheduler is not configured" }, { status: 503, headers });
  const hash = (value: string) => createHash("sha256").update(value).digest();
  if (!timingSafeEqual(hash(request.headers.get("authorization") ?? ""), hash(`Bearer ${secret}`)))
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  try { return Response.json(await runScheduledEmails(), { headers }); }
  catch { return Response.json({ error: "Scheduled email processing failed. Check server configuration and scheduled delivery results." }, { status: 500, headers }); }
}
