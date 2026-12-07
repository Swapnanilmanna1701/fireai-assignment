import { createHash, timingSafeEqual } from "node:crypto";
import { runDaily } from "@/lib/daily-job";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret)
    return Response.json({ error: "Cron is not configured" }, { status: 503 });
  const provided = request.headers.get("authorization") ?? "";
  const hash = (s: string) => createHash("sha256").update(s).digest();
  if (!timingSafeEqual(hash(provided), hash(`Bearer ${secret}`)))
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return Response.json(await runDaily());
  } catch {
    return Response.json(
      {
        error:
          "Daily job failed. Check server configuration and the notification log.",
      },
      { status: 500 },
    );
  }
}
