import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deliverTenantReminder } from "../src/lib/tenant-delivery";
import { tenantReminderPlan } from "../src/lib/tenant-reminders";
import { reminderData } from "./fixtures/tenant-reminder";
import { emailFailureMessage } from "../src/lib/email-errors";

const request = vi.fn();
const reminder = () => tenantReminderPlan(reminderData(), "2026-01-06").reminders[0];
beforeEach(() => {
  vi.stubEnv("DEMO_PAYMENTS_ENABLED", "false");
  request.mockReset(); vi.stubGlobal("fetch", request);
  for (const [key, value] of Object.entries({ RESEND_API_KEY: "test-email-secret", EMAIL_FROM: "Bhara <billing@example.test>", WHATSAPP_API_VERSION: "v27.0", WHATSAPP_PHONE_NUMBER_ID: "123456", WHATSAPP_ACCESS_TOKEN: "test-wa-secret", WHATSAPP_RENT_TEMPLATE: "bhara_monthly_bill_overdue", WHATSAPP_TEMPLATE_LANGUAGE: "en" })) vi.stubEnv(key, value);
});
it("adds the same demo checkout to automated and scheduled tenant email delivery", async () => {
  vi.stubEnv("DEMO_PAYMENTS_ENABLED", "true");
  vi.stubEnv("DEMO_PAYMENT_SECRET", "automatic-email-test-secret-at-least-32-characters");
  vi.stubEnv("DEMO_PAYMENT_BASE_URL", "https://bhara.example.test");
  request.mockResolvedValue(new Response(JSON.stringify({ id: "email-receipt" }), { status: 200 }));
  const notice = reminder();
  notice.unitId = "11111111-1111-4111-8111-111111111111";
  notice.tenant.id = "22222222-2222-4222-8222-222222222222";
  await deliverTenantReminder("tenant_email", notice, "test-link-key");
  const body = JSON.parse(request.mock.calls[0][1].body);
  expect(body.text).toContain("Open test checkout: https://bhara.example.test/pay#");
  expect(body.text).toContain("Simulated payments do not settle your actual bill");
  expect(body.html).toContain(">Pay bill (test)</a>");
  expect(body.text).toContain(body.html.match(/href="([^"]+)"/)[1]);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
it("submits email to the tenant with all amounts and an idempotency key", async () => {
  request.mockResolvedValue(new Response(JSON.stringify({ id: "email-receipt" }), { status: 200 }));
  const notice = reminder();
  expect(await deliverTenantReminder("tenant_email", notice, "unique-key")).toBe("email-receipt");
  const [url, options] = request.mock.calls[0];
  expect(url).toBe("https://api.resend.com/emails");
  expect(options.headers["Idempotency-Key"]).toBe("unique-key");
  expect(JSON.parse(options.body)).toMatchObject({ to: ["resident@example.test"], text: notice.text });
  expect(JSON.parse(options.body)).not.toHaveProperty("html");
});
it("submits the approved WhatsApp template with 11 ordered body variables", async () => {
  request.mockResolvedValue(new Response(JSON.stringify({ messages: [{ id: "wa-receipt" }] }), { status: 200 }));
  const notice = reminder();
  expect(await deliverTenantReminder("tenant_whatsapp", notice, "key")).toBe("wa-receipt");
  const [url, options] = request.mock.calls[0];
  expect(url).toBe("https://graph.facebook.com/v27.0/123456/messages");
  const body = JSON.parse(options.body);
  expect(body).toMatchObject({ messaging_product: "whatsapp", to: "919876543210", type: "template", template: { name: "bhara_monthly_bill_overdue", language: { code: "en" } } });
  expect(body.template.components[0].parameters.map((parameter: { text: string }) => parameter.text)).toEqual(notice.parameters);
});
it("does not call a provider for disabled channels or invalid destinations", async () => {
  const notice = reminder(); notice.tenant.reminder_email = false;
  await expect(deliverTenantReminder("tenant_email", notice, "key")).rejects.toThrow("Enable email");
  notice.tenant.phone = "9876543210";
  await expect(deliverTenantReminder("tenant_whatsapp", notice, "key")).rejects.toThrow("country code");
  expect(request).not.toHaveBeenCalled();
});
it("rejects missing provider configuration and unexpected receipts", async () => {
  vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "");
  await expect(deliverTenantReminder("tenant_whatsapp", reminder(), "key")).rejects.toThrow("WHATSAPP_ACCESS_TOKEN is not configured");
  expect(request).not.toHaveBeenCalled();
  vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-secret");
  request.mockResolvedValue(new Response("{}", { status: 200 }));
  await expect(deliverTenantReminder("tenant_whatsapp", reminder(), "key")).rejects.toThrow("no message receipt");
  request.mockResolvedValue(new Response("{}", { status: 200 }));
  await expect(deliverTenantReminder("tenant_email", reminder(), "key")).rejects.toThrow("no email receipt");
});
it("reports HTTP errors without leaking provider responses or credentials", async () => {
  request.mockResolvedValue(new Response("private provider response", { status: 429 }));
  await expect(deliverTenantReminder("tenant_whatsapp", reminder(), "key")).rejects.toThrow(/^WhatsApp provider returned HTTP 429$/);
});
it("retains the Resend HTTP status for a safe delivery diagnosis", async () => {
  request.mockResolvedValue(new Response("private provider response", { status: 403 }));
  const error = await deliverTenantReminder("tenant_email", reminder(), "key").catch((error: unknown) => error);
  expect(error).toMatchObject({ status: 403 });
  expect(emailFailureMessage(error)).toContain("verified sender domain");
  expect(emailFailureMessage(error)).not.toContain("private provider response");
});
