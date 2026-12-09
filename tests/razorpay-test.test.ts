import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { createRazorpayTestOrder, razorpayTestConfig, verifyRazorpayTestPayment } from "../src/lib/razorpay-test";
import { POST } from "../src/app/api/payments/demo/route";

const keyId = "rzp_test_unitTestOnly";
const secret = "unit-test-provider-secret";
const orderId = "order_unitTestOnly";
const paymentId = "pay_unitTestOnly";
const amount = 1114500;
const provider = vi.fn();
const json = (value: unknown, status = 200) => Response.json(value, { status });
const orderResponse = () => json({ id: orderId, amount, currency: "INR" });
const paymentResponse = (changes: object = {}) => json({ id: paymentId, order_id: orderId, amount, currency: "INR", status: "captured", captured: true, amount_refunded: 0, ...changes });
const signature = createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
const post = (body: object) => POST(new Request("https://bhara.example.test/api/payments/demo", { method: "POST", body: JSON.stringify(body) }));
async function issued(token = "bill-token") {
  provider.mockResolvedValueOnce(orderResponse());
  const order = await createRazorpayTestOrder(amount, token);
  return { orderId: order.id, paymentId, signature, proof: order.proof, expires: order.expires };
}
beforeEach(() => {
  vi.stubEnv("RAZORPAY_TEST_KEY_ID", keyId); vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", secret);
  provider.mockReset(); vi.stubGlobal("fetch", provider);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

it("keeps credentials server-side and creates a full INR test order without tenant contact details", async () => {
  const payment = await issued();
  const [url, request] = provider.mock.calls[0];
  expect(url).toBe("https://api.razorpay.com/v1/orders");
  expect(request.headers.Authorization).toBe(`Basic ${Buffer.from(`${keyId}:${secret}`).toString("base64")}`);
  expect(JSON.parse(request.body)).toEqual({ amount, currency: "INR", partial_payment: false, receipt: expect.stringMatching(/^bhara_[a-f0-9]{32}$/) });
  expect(JSON.stringify(payment)).not.toContain(secret);
  expect(JSON.stringify(payment)).not.toContain("bill-token");
});
it("defaults to mock checkout when unset and refuses live or incomplete credentials before any API call", async () => {
  vi.stubEnv("RAZORPAY_TEST_KEY_ID", ""); vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", "");
  expect(razorpayTestConfig()).toBeNull();
  await expect(createRazorpayTestOrder(amount, "")).rejects.toThrow("not configured");
  vi.stubEnv("RAZORPAY_TEST_KEY_ID", "rzp_live_example"); vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", secret);
  await expect(createRazorpayTestOrder(amount, "")).rejects.toThrow("Live keys are not allowed");
  expect((await post({ action: "order", expectedDue: amount })).status).toBe(503);
  vi.stubEnv("RAZORPAY_TEST_KEY_ID", keyId); vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", "");
  expect(razorpayTestConfig).toThrow("not configured");
  expect(provider).not.toHaveBeenCalled();
});
it.each(["bill", "amount", "order", "proof", "signature", "expired"])("rejects a changed %s before querying Razorpay", async (change) => {
  vi.useFakeTimers();
  const payment = await issued();
  provider.mockClear();
  if (change === "order") payment.orderId = "order_other";
  if (change === "proof") payment.proof = "0".repeat(64);
  if (change === "signature") payment.signature = "0".repeat(64);
  if (change === "expired") vi.advanceTimersByTime(30 * 60 * 1000);
  await expect(verifyRazorpayTestPayment(payment, change === "amount" ? amount - 1 : amount, change === "bill" ? "other-token" : "bill-token")).rejects.toThrow();
  expect(provider).not.toHaveBeenCalled();
});
it.each([
  { amount: 1 }, { currency: "USD" }, { order_id: "order_other" }, { id: "pay_other" },
  { status: "failed" }, { captured: false }, { amount_refunded: 100 },
])("rejects a signed response whose provider payment is mismatched or unsettled: %j", async (changes) => {
  const payment = await issued();
  provider.mockResolvedValueOnce(paymentResponse(changes));
  await expect(verifyRazorpayTestPayment(payment, amount, "bill-token")).rejects.toThrow("not confirmed");
});
it("distinguishes authorization from capture and verifies the same order again without creating another", async () => {
  const payment = await issued();
  provider.mockResolvedValueOnce(paymentResponse({ status: "authorized", captured: false }));
  expect(await verifyRazorpayTestPayment(payment, amount, "bill-token")).toEqual({ status: "authorized", receipt: paymentId });
  provider.mockResolvedValueOnce(paymentResponse());
  expect(await verifyRazorpayTestPayment(payment, amount, "bill-token")).toEqual({ status: "verified", receipt: paymentId });
  expect(provider.mock.calls.map(([url, request]) => [url, request.method])).toEqual([
    ["https://api.razorpay.com/v1/orders", "POST"],
    [`https://api.razorpay.com/v1/payments/${paymentId}`, "GET"],
    [`https://api.razorpay.com/v1/payments/${paymentId}`, "GET"],
  ]);
});
it("sanitizes provider errors and refuses malformed provider orders", async () => {
  provider.mockResolvedValueOnce(json({ error: { description: secret } }, 401));
  await expect(createRazorpayTestOrder(amount, "")).rejects.toThrow("Razorpay could not confirm");
  provider.mockRejectedValueOnce(new Error(secret));
  await expect(createRazorpayTestOrder(amount, "")).rejects.not.toThrow(secret);
  provider.mockResolvedValueOnce(json({ id: orderId, amount: 1, currency: "INR" }));
  await expect(createRazorpayTestOrder(amount, "")).rejects.toThrow("invalid test order");
});
it("connects the public sample API to server-created orders and verifies checkout without database writes", async () => {
  expect((await (await post({ action: "view" })).json()).gateway).toBe("razorpay-test");
  provider.mockResolvedValueOnce(orderResponse());
  const response = await post({ action: "order", expectedDue: amount });
  expect(response.status).toBe(200);
  const checkout = await response.json();
  expect(checkout.order).toMatchObject({ id: orderId, keyId, amount, currency: "INR" });
  expect(JSON.stringify(checkout)).not.toContain(secret);
  provider.mockResolvedValueOnce(paymentResponse());
  const verified = await post({ action: "verify", expectedDue: amount, payment: {
    orderId, paymentId, signature, proof: checkout.order.proof, expires: checkout.order.expires,
  } });
  expect(verified.status).toBe(200);
  expect(await verified.json()).toMatchObject({ status: "verified", receipt: paymentId, bill: { paid: 0, due: 11145 } });
});
it("rejects stale balances, arbitrary amounts, malformed signatures and untrusted IDs at the API boundary", async () => {
  expect((await post({ action: "order", expectedDue: amount - 1 })).status).toBe(409);
  expect((await post({ action: "order", expectedDue: amount, amount: 1 })).status).toBe(400);
  expect((await post({ action: "verify", expectedDue: amount, payment: { orderId: "../orders", paymentId, signature: "invalid", proof: "x", expires: Date.now() } })).status).toBe(400);
  expect(provider).not.toHaveBeenCalled();
});
