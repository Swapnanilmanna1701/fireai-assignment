import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { TenantReminder } from "./tenant-reminders";
import { dateSchema } from "./validation";
import { istToday } from "./rules";

export const demoAccount = { id: "bhara_demo_owner", name: "Bhara Demo Owner" } as const;
export class DemoPaymentError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function demoPaymentConfig() {
  if (process.env.DEMO_PAYMENTS_ENABLED !== "true")
    throw new DemoPaymentError(503, "Developer test checkout is disabled. Ask the owner to enable it.");
  const secret = process.env.DEMO_PAYMENT_SECRET ?? "";
  let base: URL;
  try { base = new URL(process.env.DEMO_PAYMENT_BASE_URL ?? ""); }
  catch { throw new DemoPaymentError(503, "Developer test checkout is not configured correctly."); }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (secret.length < 32 || (base.protocol !== "https:" && !(local && base.protocol === "http:")) ||
    base.username || base.password || base.pathname !== "/" || base.search || base.hash)
    throw new DemoPaymentError(503, "Developer test checkout is not configured correctly.");
  return { secret, origin: base.origin };
}
const claimsSchema = z.strictObject({
  unit: z.uuid(), tenant: z.uuid(), month: dateSchema.refine((value) => value.endsWith("-01")),
  expires: z.number().int().positive(),
});
type Claims = z.infer<typeof claimsSchema>;
function signature(payload: string, secret: string) {
  return createHmac("sha256", secret).update(`bhara-demo-payment:v1:${payload}`).digest("base64url");
}
export function createDemoPaymentLink(reminder: TenantReminder, now = Date.now()) {
  const { secret, origin } = demoPaymentConfig();
  // Stable for a day so email-provider retries reuse the same message body.
  const expires = Date.parse(`${istToday(new Date(now))}T00:00:00+05:30`) + 7 * 86400000;
  const claims = claimsSchema.parse({ unit: reminder.unitId, tenant: reminder.tenant.id, month: reminder.month, expires });
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${origin}/pay#${payload}.${signature(payload, secret)}`;
}
export function verifyDemoPaymentToken(token: string, now = Date.now()): Claims {
  const { secret } = demoPaymentConfig();
  const invalid = () => new DemoPaymentError(410, "This test payment link is invalid or expired. Ask the owner for a new link.");
  if (token.length > 1024 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) throw invalid();
  const [payload, supplied] = token.split(".");
  const expected = signature(payload, secret);
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))) throw invalid();
  let claims;
  try { claims = claimsSchema.parse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))); }
  catch { throw invalid(); }
  if (claims.expires <= now || claims.expires > now + 7 * 86400000) throw invalid();
  return claims;
}
function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
export function tenantEmailContent(reminder: TenantReminder) {
  if (process.env.DEMO_PAYMENTS_ENABLED !== "true") return { text: reminder.text, html: undefined };
  const url = createDemoPaymentLink(reminder);
  const notice = "DEVELOPER TEST ONLY — no real payment";
  const footer = "No Bhara account is needed. This link expires in seven days. Simulated payments do not settle your actual bill. Contact the owner to arrange real payment.";
  return {
    text: `${reminder.text}\n\n${notice}\nOpen test checkout: ${url}\n${footer}`,
    html: `<!doctype html><html lang="en"><body style="margin:0;padding:24px;background-color:#ffffff;color:#17212b;font-family:Arial,sans-serif;font-size:16px;line-height:1.6">
<div style="max-width:600px;margin:0 auto">
<p>${escapeHtml(reminder.text).replaceAll("\n", "<br>")}</p>
<p><strong>${notice}</strong></p>
<table role="presentation" border="0" cellpadding="0" cellspacing="0"><tr><td bgcolor="#174e36" style="border-radius:6px;text-align:center">
<a href="${escapeHtml(url)}" style="display:inline-block;border:14px solid #174e36;border-left-width:24px;border-right-width:24px;border-radius:6px;background-color:#174e36;color:#ffffff;font-size:16px;font-weight:bold;line-height:24px;text-decoration:none">Pay bill (test)</a>
</td></tr></table>
<p>${footer}</p>
</div></body></html>`,
  };
}

export type DemoCheckout = {
  account: typeof demoAccount;
  bill: { apartment: string; flat: string; month: string; baseRent: number; electricity: number; water: number; total: number; paid: number; due: number };
  sample: boolean;
  qr: string;
  gateway: "mock" | "razorpay-test";
  status: "ready" | "simulated" | "failed" | "verified" | "authorized";
  order?: import("./razorpay-test").RazorpayTestOrder;
  receipt?: string;
};
