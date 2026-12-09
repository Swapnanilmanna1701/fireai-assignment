import { createHash } from "node:crypto";
import QRCode from "qrcode";
import { z } from "zod";
import { AccessError } from "@/lib/auth";
import { authorizeRequest } from "@/lib/server-auth";
import { serviceClient } from "@/lib/server-client";
import { readBill, billRequestSchema, BillError } from "@/lib/bill-data";
import { tenantReminderPlan } from "@/lib/tenant-reminders";
import { istToday, monthOf } from "@/lib/rules";
import { cors } from "@/lib/api-cors";
import { createDemoPaymentLink, demoAccount, demoPaymentConfig, DemoPaymentError, verifyDemoPaymentToken, type DemoCheckout } from "@/lib/demo-payment-links";
import { createRazorpayTestOrder, razorpayTestConfig, razorpayVerificationSchema, verifyRazorpayTestPayment } from "@/lib/razorpay-test";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const inputSchema = z.discriminatedUnion("action", [
  billRequestSchema.extend({ action: z.literal("create") }),
  z.strictObject({ action: z.literal("view"), token: z.string().min(1).max(1024).optional() }),
  z.strictObject({ action: z.enum(["success", "failure", "order"]), token: z.string().min(1).max(1024).optional(), expectedDue: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) }),
  z.strictObject({ action: z.literal("verify"), token: z.string().min(1).max(1024).optional(), expectedDue: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), payment: razorpayVerificationSchema }),
]);
export async function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: cors(request) });
}
export async function POST(request: Request) {
  const headers = { ...cors(request), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };
  try {
    const raw = await request.text();
    if (raw.length > 2048) throw new DemoPaymentError(400, "Invalid test checkout request.");
    const input = inputSchema.safeParse(JSON.parse(raw));
    if (!input.success) throw new DemoPaymentError(400, "Invalid test checkout request.");
    let origin = new URL(request.url).origin;
    if (input.data.action === "create") {
      demoPaymentConfig();
      const { client } = await authorizeRequest(request);
      const { unitId, month } = input.data;
      const data = await readBill(client, unitId, month);
      const reminder = tenantReminderPlan(data, istToday(), month).reminders.find((item) => item.unitId === unitId);
      if (!reminder) throw new DemoPaymentError(409, "A complete, unpaid bill with one billed tenant is required for a test payment link.");
      return Response.json({ url: createDemoPaymentLink(reminder) }, { headers });
    }
    const { token, action } = input.data;
    let bill: DemoCheckout["bill"] = { apartment: "Demo Apartments", flat: "101", month: monthOf(istToday()), baseRent: 10000, electricity: 895, water: 250, total: 11145, paid: 0, due: 11145 };
    if (token) {
      const claims = verifyDemoPaymentToken(token);
      origin = demoPaymentConfig().origin;
      const data = await readBill(serviceClient(), claims.unit, claims.month);
      const reminder = tenantReminderPlan(data, istToday(), claims.month).reminders.find((item) => item.unitId === claims.unit && item.tenant.id === claims.tenant);
      if (!reminder) throw new DemoPaymentError(409, "This bill is paid, incomplete, or no longer available for this link. Contact the owner.");
      const { apartment, flat, month, baseRent, electricity, water, total, paid, due } = reminder;
      bill = { apartment, flat, month, baseRent, electricity, water, total, paid, due };
    }
    const duePaise = Math.round(bill.due * 100);
    if (action !== "view" && input.data.expectedDue !== duePaise)
      throw new DemoPaymentError(409, "The bill balance changed. Reload this page to review the latest amount.");
    const razorpay = Boolean(razorpayTestConfig());
    const checkout: DemoCheckout = {
      account: demoAccount, bill, sample: !token,
      gateway: razorpay ? "razorpay-test" : "mock",
      qr: await QRCode.toDataURL(`${origin}/pay${razorpay ? "?checkout=razorpay" : ""}${token ? `#${token}` : ""}`, { width: 320, margin: 4 }),
      status: action === "success" ? "simulated" : action === "failure" ? "failed" : "ready",
    };
    // shortcut: demo receipts are deterministic but not stored; live payments need a verified provider webhook and durable ledger.
    if (action === "success") checkout.receipt = `DEMO-${createHash("sha256").update(`${token ?? "sample"}:${bill.month}:${duePaise}:${demoAccount.id}`).digest("hex").slice(0, 16)}`;
    if (action === "order") checkout.order = await createRazorpayTestOrder(duePaise, token ?? "");
    if (input.data.action === "verify") Object.assign(checkout, await verifyRazorpayTestPayment(input.data.payment, duePaise, token ?? ""));
    return Response.json(checkout, { headers });
  } catch (error) {
    if (error instanceof DemoPaymentError || error instanceof AccessError || error instanceof BillError)
      return Response.json({ error: error.message }, { status: error.status, headers });
    if (error instanceof SyntaxError) return Response.json({ error: "Invalid test checkout request." }, { status: 400, headers });
    return Response.json({ error: "Could not load the test checkout. Try again later or contact the owner." }, { status: 500, headers });
  }
}
