import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mailer = vi.hoisted(() => ({ createTransport: vi.fn(), sendMail: vi.fn() }));
vi.mock("node:module", () => ({ createRequire: () => () => mailer }));
import { sendEmail } from "../src/lib/notifications";
import { deliverTenantReminder } from "../src/lib/tenant-delivery";
import { tenantReminderPlan } from "../src/lib/tenant-reminders";
import { verifyDemoPaymentToken } from "../src/lib/demo-payment-links";
import { reminderData } from "./fixtures/tenant-reminder";

beforeEach(() => {
  for (const [key, value] of Object.entries({
    RESEND_API_KEY: "", EMAIL_FROM: "Bhara <billing@example.test>", SMTP_HOST: "smtp.example.test",
    SMTP_USER: "test-user", SMTP_PASSWORD: "test-password", SMTP_PORT: "465",
    DEMO_PAYMENTS_ENABLED: "true", DEMO_PAYMENT_SECRET: "smtp-test-payment-secret-at-least-32-characters",
    DEMO_PAYMENT_BASE_URL: "https://bhara.example.test",
  })) vi.stubEnv(key, value);
  mailer.sendMail.mockReset().mockResolvedValue({ messageId: "smtp-receipt" });
  mailer.createTransport.mockReset().mockReturnValue({ sendMail: mailer.sendMail });
});
afterEach(() => vi.unstubAllEnvs());

it("sends a working payment button and plain-text fallback through SMTP", async () => {
  const reminder = tenantReminderPlan(reminderData(), "2026-01-06").reminders[0];
  reminder.unitId = "11111111-1111-4111-8111-111111111111";
  reminder.tenant.id = "22222222-2222-4222-8222-222222222222";
  expect(await deliverTenantReminder("tenant_email", reminder, "smtp-test")).toBe("smtp-receipt");
  expect(mailer.sendMail).toHaveBeenCalledTimes(1);
  const message = mailer.sendMail.mock.calls[0][0];
  expect(message.to).toBe(reminder.tenant.email);
  expect(message.html).toContain(">Pay bill (test)</a>");
  const url = message.html.match(/href="([^"]+)"/)[1];
  expect(message.text).toContain(`Open test checkout: ${url}`);
  expect(verifyDemoPaymentToken(new URL(url).hash.slice(1))).toMatchObject({ unit: reminder.unitId, tenant: reminder.tenant.id, month: reminder.month });
  expect(message.html.replace(/<[^>]*>/g, "")).not.toContain(url);
});

it("keeps emails without a tenant payment link as plain text", async () => {
  await sendEmail("owner@example.test", "Rental update", "Your rental summary", "owner-test");
  expect(mailer.sendMail.mock.calls[0][0]).toMatchObject({ text: "Your rental summary", html: undefined });
});
