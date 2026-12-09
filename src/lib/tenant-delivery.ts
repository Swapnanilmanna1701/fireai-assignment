import { sendEmail } from "./notifications";
import { whatsappRecipient, type TenantReminder } from "./tenant-reminders";
import { tenantEmailContent } from "./demo-payment-links";

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}
export async function deliverTenantReminder(channel: "tenant_email" | "tenant_whatsapp", reminder: TenantReminder, key: string) {
  if (channel === "tenant_email") {
    if (!reminder.tenant.reminder_email || !reminder.tenant.email) throw new Error("Enable email reminders and enter the tenant email");
    const { text, html } = tenantEmailContent(reminder);
    return sendEmail(reminder.tenant.email, `Bhara · ${reminder.month.slice(0, 7)} rent bill overdue`, text, key, html);
  }
  const to = whatsappRecipient(reminder.tenant.phone);
  if (!reminder.tenant.reminder_whatsapp || !to) throw new Error("Enable WhatsApp reminders and enter the tenant phone with country code");
  const version = required("WHATSAPP_API_VERSION"), phoneId = required("WHATSAPP_PHONE_NUMBER_ID");
  if (!/^v\d+\.0$/.test(version) || !/^\d+$/.test(phoneId)) throw new Error("Set valid WhatsApp API version and phone number ID");
  const response = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
    method: "POST", signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${required("WHATSAPP_ACCESS_TOKEN")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: to.slice(1), type: "template",
      template: { name: required("WHATSAPP_RENT_TEMPLATE"), language: { code: required("WHATSAPP_TEMPLATE_LANGUAGE") },
        components: [{ type: "body", parameters: reminder.parameters.map((text) => ({ type: "text", text })) }] } }),
  });
  if (!response.ok) throw new Error(`WhatsApp provider returned HTTP ${response.status}`);
  const result = await response.json();
  if (typeof result.messages?.[0]?.id !== "string") throw new Error("WhatsApp provider returned no message receipt");
  return result.messages[0].id as string;
}
