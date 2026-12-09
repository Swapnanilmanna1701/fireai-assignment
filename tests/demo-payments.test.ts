import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import QRCode from "qrcode";
import { reminderData } from "./fixtures/tenant-reminder";
import { tenantReminderPlan } from "../src/lib/tenant-reminders";
import { createDemoPaymentLink, demoAccount, demoPaymentConfig, tenantEmailContent, verifyDemoPaymentToken } from "../src/lib/demo-payment-links";
const state = vi.hoisted(() => ({ authorize: vi.fn(), read: vi.fn(), service: vi.fn() }));
vi.mock("../src/lib/server-auth", () => ({ authorizeRequest: state.authorize }));
vi.mock("../src/lib/server-client", () => ({ serviceClient: state.service }));
vi.mock("../src/lib/bill-data", async (original) => ({ ...await original<typeof import("../src/lib/bill-data")>(), readBill: state.read }));
import { AccessError } from "../src/lib/auth";
import { POST } from "../src/app/api/payments/demo/route";
const unit = "11111111-1111-4111-8111-111111111111";
const tenant = "22222222-2222-4222-8222-222222222222";
const secret = "unit-tests-only-secret-with-at-least-32-characters";
const month = "2026-01-01";
let data: ReturnType<typeof reminderData>;
const reminder = () => tenantReminderPlan(data, "2026-01-06", month).reminders[0];
const token = () => new URL(createDemoPaymentLink(reminder())).hash.slice(1);
const post = (body: unknown) => POST(new Request("https://bhara.example.test/api/payments/demo", { method: "POST", body: JSON.stringify(body) }));
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-02-03T04:00:00Z"));
  vi.stubEnv("DEMO_PAYMENTS_ENABLED", "true"); vi.stubEnv("DEMO_PAYMENT_SECRET", secret); vi.stubEnv("DEMO_PAYMENT_BASE_URL", "https://bhara.example.test");
  vi.stubEnv("RAZORPAY_TEST_KEY_ID", ""); vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", "");
  data = reminderData();
  data.units[0].id = unit; data.tenants[0].id = tenant;
  data.tenancies[0].unit_id = unit; data.tenancies[0].tenant_id = tenant;
  data.rent_records[0].unit_id = unit; data.utility_bills.forEach((bill) => bill.unit_id = unit);
  state.authorize.mockReset().mockResolvedValue({ client: "owner-client" });
  state.read.mockReset().mockImplementation(async () => structuredClone(data));
  state.service.mockReset().mockReturnValue("service-client");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

it("creates a stable, expiring link scoped to the tenant, flat and bill without contact details", () => {
  const link = createDemoPaymentLink(reminder());
  expect(link).toMatch(/^https:\/\/bhara.example.test\/pay#/);
  expect(createDemoPaymentLink(reminder(), Date.now() + 1000)).toBe(link);
  expect(createDemoPaymentLink(reminder(), Date.parse("2026-02-02T23:00:00Z"))).toBe(link);
  expect(verifyDemoPaymentToken(token())).toMatchObject({ unit, tenant, month });
  const payload = Buffer.from(token().split(".")[0], "base64url").toString();
  expect(payload).not.toContain("resident@example.test"); expect(payload).not.toContain("Resident");
  const issued = token();
  vi.advanceTimersByTime(7 * 86400000);
  expect(() => verifyDemoPaymentToken(issued)).toThrow("expired");
});
it.each(["", "x", "abc.def", "a".repeat(1100)])("rejects malformed tokens: %s", (value) => {
  expect(() => verifyDemoPaymentToken(value)).toThrow("invalid or expired");
});
it("rejects tampering, changed secrets and incorrectly structured signed claims", () => {
  const issued = token();
  const [payload, signature] = issued.split(".");
  const changed = Buffer.from(JSON.stringify({ ...verifyDemoPaymentToken(issued), unit: tenant })).toString("base64url");
  expect(() => verifyDemoPaymentToken(`${changed}.${signature}`)).toThrow("invalid");
  const bad = Buffer.from(JSON.stringify({ unit, tenant, month, expires: Date.now() + 1000, account: "someone-else" })).toString("base64url");
  const signed = createHmac("sha256", secret).update(`bhara-demo-payment:v1:${bad}`).digest("base64url");
  expect(() => verifyDemoPaymentToken(`${bad}.${signed}`)).toThrow("invalid");
  vi.stubEnv("DEMO_PAYMENT_SECRET", "a-different-long-test-secret-for-revocation");
  expect(() => verifyDemoPaymentToken(`${payload}.${signature}`)).toThrow("invalid");
});
it.each(["http://public.example.test", "https://user:password@example.test", "https://example.test/pay", "https://example.test?x=1", "javascript:alert(1)"])("rejects unsafe configured origins: %s", (origin) => {
  vi.stubEnv("DEMO_PAYMENT_BASE_URL", origin);
  expect(() => demoPaymentConfig()).toThrow("not configured");
});
it("requires explicit enablement and a long secret, but permits localhost development", async () => {
  vi.stubEnv("DEMO_PAYMENTS_ENABLED", "false");
  expect(tenantEmailContent(reminder())).toEqual({ text: reminder().text, html: undefined });
  expect((await post({ action: "view", token: "disabled" })).status).toBe(503);
  expect((await post({ action: "view" })).status).toBe(200);
  vi.stubEnv("DEMO_PAYMENTS_ENABLED", "true"); vi.stubEnv("DEMO_PAYMENT_SECRET", "short");
  expect(() => demoPaymentConfig()).toThrow("not configured");
  vi.stubEnv("DEMO_PAYMENT_SECRET", secret); vi.stubEnv("DEMO_PAYMENT_BASE_URL", "http://localhost:3000");
  expect(demoPaymentConfig().origin).toBe("http://localhost:3000");
  expect(state.read).not.toHaveBeenCalled();
});
it("labels email links as tests without promising a real collection", () => {
  const { text, html } = tenantEmailContent(reminder());
  expect(text).toContain("DEVELOPER TEST ONLY");
  expect(text).toContain("Open test checkout: https://bhara.example.test/pay#");
  expect(text).toContain("do not settle your actual bill");
  expect(html).toContain(">Pay bill (test)</a>");
  const href = html!.match(/href="([^"]+)"/)![1];
  expect(text).toContain(`Open test checkout: ${href}\n`);
  expect(verifyDemoPaymentToken(new URL(href).hash.slice(1))).toMatchObject({ unit, tenant, month });
  const visible = html!.replace(/<[^>]*>/g, "");
  expect(visible).not.toContain("https://");
  expect(visible).toContain("do not settle your actual bill");
});
it("escapes tenant and bill text so email content cannot inject markup or replace the payment button", () => {
  const notice = { ...reminder(), text: `Hello <img src=x onerror="alert(1)"> & O'Reilly\n<a href="https://other.example">Pay here</a>` };
  const { text, html } = tenantEmailContent(notice);
  expect(text).toContain(notice.text);
  expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; O&#39;Reilly<br>");
  expect(html).not.toContain("<img");
  expect(html!.match(/<a /g)).toHaveLength(1);
});
it("offers a sample checkout and failure/success simulations without authentication or database access", async () => {
  const response = await post({ action: "view" });
  expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toMatchObject({ sample: true, account: demoAccount, status: "ready", qr: expect.stringMatching(/^data:image\/png;base64,/), bill: { due: 11145 } });
  expect(await (await post({ action: "failure", expectedDue: 1114500 })).json()).toMatchObject({ status: "failed" });
  const paid = await (await post({ action: "success", expectedDue: 1114500 })).json();
  expect(paid).toMatchObject({ status: "simulated", account: demoAccount, receipt: expect.stringMatching(/^DEMO-/) });
  expect((await (await post({ action: "success", expectedDue: 1114500 })).json()).receipt).toBe(paid.receipt);
  expect(state.authorize).not.toHaveBeenCalled(); expect(state.read).not.toHaveBeenCalled(); expect(state.service).not.toHaveBeenCalled();
});
it.each([
  { razorpay: true, tenantBill: true }, { razorpay: true, tenantBill: false },
  { razorpay: false, tenantBill: true }, { razorpay: false, tenantBill: false },
])("encodes the appropriate QR destination and preserves the bill token: %j", async ({ razorpay, tenantBill }) => {
  if (razorpay) {
    vi.stubEnv("RAZORPAY_TEST_KEY_ID", "rzp_test_unitTestOnly"); vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", "test-secret");
  }
  const issued = tenantBill ? token() : undefined;
  const encode = vi.spyOn(QRCode, "toDataURL");
  try {
    const response = await post({ action: "view", ...(issued ? { token: issued } : {}) });
    expect(response.status).toBe(200);
    expect(encode).toHaveBeenCalledExactlyOnceWith(
      `https://bhara.example.test/pay${razorpay ? "?checkout=razorpay" : ""}${issued ? `#${issued}` : ""}`,
      expect.objectContaining({ width: 320, margin: 4 }),
    );
    if (issued) expect(verifyDemoPaymentToken(new URL(encode.mock.calls[0][0] as string).hash.slice(1))).toMatchObject({ unit, tenant, month });
  } finally { encode.mockRestore(); }
});
it("only authenticated owners can create bill links", async () => {
  state.authorize.mockRejectedValueOnce(new AccessError(401, "Sign in again"));
  expect((await post({ action: "create", unitId: unit, month })).status).toBe(401);
  expect(state.read).not.toHaveBeenCalled();
  const response = await post({ action: "create", unitId: unit, month });
  expect(response.status).toBe(200);
  expect(state.read).toHaveBeenCalledWith("owner-client", unit, month);
  expect(verifyDemoPaymentToken(new URL((await response.json()).url).hash.slice(1))).toMatchObject({ unit, tenant, month });
  expect(state.service).not.toHaveBeenCalled();
});
it("checks a signed link before privileged reads and only returns the specified bill", async () => {
  expect((await post({ action: "view", token: "invalid" })).status).toBe(410);
  expect(state.service).not.toHaveBeenCalled();
  const result = await (await post({ action: "view", token: token() })).json();
  expect(state.read).toHaveBeenCalledWith("service-client", unit, month);
  expect(result).toMatchObject({ sample: false, account: demoAccount, bill: { due: 11145.51, electricity: 895.01, water: 250.50 } });
  expect(JSON.stringify(result)).not.toContain("resident@example.test");
  expect(state.authorize).not.toHaveBeenCalled();
});
it.each(["paid", "incomplete", "changed tenant", "ambiguous"])("rejects a previously signed link when the bill is %s", async (scenario) => {
  const issued = token();
  if (scenario === "paid") {
    data.payments.push({ id: "p", rent_record_id: "r", amount: 10000, paid_on: "2026-01-20", mode: "bank", note: "", reference: "", created_at: "2026-01-20T00:00:00Z", voided_at: null, void_reason: null });
    data.utility_bills.forEach((bill) => bill.paid_on = "2026-01-20");
  }
  if (scenario === "incomplete") data.utility_bills.pop();
  if (scenario === "changed tenant") { data.tenants[0].id = unit; data.tenancies[0].tenant_id = unit; }
  if (scenario === "ambiguous") data.rent_records.push({ ...data.rent_records[0], id: "other", tenancy_id: "missing" });
  expect((await post({ action: "view", token: issued })).status).toBe(409);
});
it("rechecks balances before a simulation and never records a real payment", async () => {
  const issued = token();
  const original = structuredClone(data);
  const response = await post({ action: "success", token: issued, expectedDue: 1114551 });
  expect(response.status).toBe(200); expect(data).toEqual(original);
  data.utility_bills[0].paid_on = "2026-01-20";
  expect((await post({ action: "success", token: issued, expectedDue: 1114551 })).status).toBe(409);
  expect(await (await post({ action: "view", token: issued })).json()).toMatchObject({ bill: { due: 10250.50 } });
});
it("rechecks tenant bill balances before a Razorpay order and preserves the rent ledger", async () => {
  const issued = token();
  vi.stubEnv("RAZORPAY_TEST_KEY_ID", "rzp_test_unitTestOnly"); vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", "test-secret");
  const original = structuredClone(data);
  const provider = vi.fn().mockResolvedValue(Response.json({ id: "order_test", amount: 1114551, currency: "INR" }));
  vi.stubGlobal("fetch", provider);
  try {
    const response = await post({ action: "order", token: issued, expectedDue: 1114551 });
    expect(response.status).toBe(200); expect(data).toEqual(original);
    expect(JSON.parse(provider.mock.calls[0][1].body).amount).toBe(1114551);
    data.utility_bills[0].paid_on = "2026-01-20";
    expect((await post({ action: "order", token: issued, expectedDue: 1114551 })).status).toBe(409);
    expect(provider).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); }
});
it.each([
  { action: "success", expectedDue: 0 }, { action: "success", expectedDue: 1.5 },
  { action: "success", expectedDue: 1114500, account: "another-bank" },
  { action: "view", token: "" }, { action: "view", unitId: unit },
  { action: "create", unitId: unit, month: "9999-01-01" }, { action: "create", unitId: unit, month, amount: 1 },
])("rejects client-controlled accounts, amounts, or invalid inputs: %j", async (input) => {
  expect((await post(input)).status).toBe(400); expect(state.read).not.toHaveBeenCalled();
});
it("hides database errors and rejects malformed or oversized requests", async () => {
  state.read.mockRejectedValueOnce(new Error("private database key"));
  const response = await post({ action: "view", token: token() });
  expect(response.status).toBe(500); expect(await response.text()).not.toContain("private database key");
  expect((await POST(new Request("https://example.test", { method: "POST", body: "not json" }))).status).toBe(400);
  expect((await POST(new Request("https://example.test", { method: "POST", body: "x".repeat(2049) }))).status).toBe(400);
});
