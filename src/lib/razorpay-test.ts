import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { DemoPaymentError } from "./demo-payment-links";

export const razorpayVerificationSchema = z.strictObject({
  orderId: z.string().regex(/^order_[A-Za-z0-9]+$/).max(64),
  paymentId: z.string().regex(/^pay_[A-Za-z0-9]+$/).max(64),
  signature: z.string().regex(/^[a-f0-9]{64}$/),
  proof: z.string().regex(/^[a-f0-9]{64}$/),
  expires: z.number().int().positive(),
});
export type RazorpayVerification = z.infer<typeof razorpayVerificationSchema>;
export type RazorpayTestOrder = {
  id: string; keyId: string; amount: number; currency: "INR"; proof: string; expires: number;
};

export function razorpayTestConfig() {
  const keyId = process.env.RAZORPAY_TEST_KEY_ID?.trim() ?? "";
  const secret = process.env.RAZORPAY_TEST_KEY_SECRET?.trim() ?? "";
  if (!keyId && !secret) return null;
  if (!/^rzp_test_[A-Za-z0-9]+$/.test(keyId) || !secret)
    throw new DemoPaymentError(503, "Razorpay Test mode is not configured correctly. Live keys are not allowed.");
  return { keyId, secret };
}
function requiredConfig() {
  const config = razorpayTestConfig();
  if (!config) throw new DemoPaymentError(503, "Razorpay Test mode is not configured.");
  return config;
}
function orderProof(orderId: string, amount: number, token: string, expires: number, secret: string) {
  const bill = createHash("sha256").update(token || "sample").digest("hex");
  return createHmac("sha256", secret).update(`bhara-razorpay-test:v1:${orderId}:${amount}:${bill}:${expires}`).digest("hex");
}
function equalSignature(expected: string, supplied: string) {
  return /^[a-f0-9]{64}$/.test(supplied) && timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(supplied, "hex"));
}
async function requestRazorpay(path: string, config: NonNullable<ReturnType<typeof razorpayTestConfig>>, body?: object): Promise<unknown> {
  try {
    const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Basic ${Buffer.from(`${config.keyId}:${config.secret}`).toString("base64")}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store", signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error("Provider request failed");
    return await response.json();
  } catch {
    throw new DemoPaymentError(502, "Razorpay could not confirm this test request. Try again or check the Test dashboard.");
  }
}
export async function createRazorpayTestOrder(amount: number, token: string): Promise<RazorpayTestOrder> {
  const config = requiredConfig();
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new DemoPaymentError(400, "Invalid test payment amount.");
  const result = z.object({ id: z.string().regex(/^order_[A-Za-z0-9]+$/).max(64), amount: z.literal(amount), currency: z.literal("INR") })
    .safeParse(await requestRazorpay("orders", config, {
      amount, currency: "INR", receipt: `bhara_${randomUUID().replaceAll("-", "")}`, partial_payment: false,
    }));
  if (!result.success) throw new DemoPaymentError(502, "Razorpay returned an invalid test order.");
  const expires = Date.now() + 30 * 60 * 1000;
  return { ...result.data, keyId: config.keyId, expires, proof: orderProof(result.data.id, amount, token, expires, config.secret) };
}
export async function verifyRazorpayTestPayment(input: RazorpayVerification, amount: number, token: string) {
  const config = requiredConfig();
  const proof = orderProof(input.orderId, amount, token, input.expires, config.secret);
  if (input.expires <= Date.now() || input.expires > Date.now() + 30 * 60 * 1000 || !equalSignature(proof, input.proof))
    throw new DemoPaymentError(409, "This test order expired or does not match this bill. Check the Razorpay Test dashboard.");
  const signature = createHmac("sha256", config.secret).update(`${input.orderId}|${input.paymentId}`).digest("hex");
  if (!equalSignature(signature, input.signature)) throw new DemoPaymentError(400, "Invalid Razorpay payment signature.");
  const result = z.object({
    id: z.literal(input.paymentId), order_id: z.literal(input.orderId), amount: z.literal(amount), currency: z.literal("INR"),
    status: z.enum(["authorized", "captured"]), captured: z.boolean(), amount_refunded: z.literal(0),
  }).safeParse(await requestRazorpay(`payments/${input.paymentId}`, config));
  if (!result.success || result.data.captured !== (result.data.status === "captured"))
    throw new DemoPaymentError(409, "Razorpay has not confirmed a matching, unrefunded test payment.");
  // shortcut: test results are verified on demand without a ledger; live collections need durable reconciliation and webhooks.
  return { status: result.data.status === "captured" ? "verified" as const : "authorized" as const, receipt: input.paymentId };
}
