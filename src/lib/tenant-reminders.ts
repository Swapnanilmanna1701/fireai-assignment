import { z } from "zod";
import { daysBetween, istToday, monthLabel, monthOf, monthlyBillRows, rupees } from "./rules";
import type { Data, NotificationLog, Settings, Tenant } from "./types";

export const reminderContactSchema = z.object({
  phone: z.string().trim().max(30).refine((value) => !value || /^\+?[\d ()-]{7,30}$/.test(value), "Enter a valid phone number"),
  email: z.string().trim().max(254).pipe(z.union([z.email(), z.literal("")])),
  reminder_email: z.boolean(), reminder_whatsapp: z.boolean(),
}).superRefine((value, ctx) => {
  if (value.reminder_email && !value.email) ctx.addIssue({ code: "custom", path: ["email"], message: "Enter an email address to enable email reminders" });
  if (value.reminder_whatsapp && !whatsappRecipient(value.phone)) ctx.addIssue({ code: "custom", path: ["phone"], message: "WhatsApp needs a country code, for example +919876543210" });
});
export function whatsappRecipient(phone: string) {
  const normalized = phone.replace(/[ ()-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(normalized) ? normalized : null;
}
export function previousBillingMonth(today: string) {
  const date = new Date(`${monthOf(today)}T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - 1);
  return date.toISOString().slice(0, 10);
}
export function totalBillDueDate(month: string) {
  const date = new Date(`${month}T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1, 5);
  return date.toISOString().slice(0, 10);
}
export type TenantReminder = {
  key: string; unitId: string; month: string; dueDate: string; tenant: Tenant;
  apartment: string; flat: string; text: string; parameters: string[];
  baseRent: number; electricity: number; water: number; total: number; paid: number; due: number;
};
export function tenantReminderPlan(data: Data, today = istToday()) {
  const month = previousBillingMonth(today);
  const dueDate = totalBillDueDate(month);
  const reminders: TenantReminder[] = [];
  const issues: { unitId: string; label: string; reason: string }[] = [];
  for (const row of monthlyBillRows(data, month)) {
    const label = `${row.apartment?.name ?? "Apartment"} · Flat ${row.unit.flat_number}`;
    if (!row.complete) { issues.push({ unitId: row.unit.id, label, reason: "Complete electricity and water bills before sending a final total." }); continue; }
    if (row.due <= 0) continue;
    const tenantIds = new Set(row.records.map((record) => data.tenancies.find((item) => item.id === record.tenancy_id)?.tenant_id));
    if (!row.records.length || tenantIds.size !== 1 || tenantIds.has(undefined)) {
      issues.push({ unitId: row.unit.id, label, reason: "The billed recipient is ambiguous. Review this month's tenancy records before contacting a resident." }); continue;
    }
    const tenant = data.tenants.find((item) => tenantIds.has(item.id));
    if (!tenant || !row.apartment) { issues.push({ unitId: row.unit.id, label, reason: "Resident or apartment details are missing." }); continue; }
    const parameters = [tenant.full_name, row.apartment.name, row.unit.flat_number, monthLabel(month), dueDate,
      rupees(row.baseRent), rupees(row.electricityAmount), rupees(row.waterAmount), rupees(row.expected), rupees(row.paid), rupees(row.due)]
      .map((value) => value.replace(/\s+/g, " ").trim());
    reminders.push({ key: `tenant-bill:${row.unit.id}:${month}:${tenant.id}`, unitId: row.unit.id, month, dueDate, tenant,
      apartment: row.apartment.name, flat: row.unit.flat_number, parameters,
      baseRent: row.baseRent, electricity: row.electricityAmount, water: row.waterAmount, total: row.expected, paid: row.paid, due: row.due,
      text: `Hello ${parameters[0]},\nYour ${parameters[3]} bill for ${parameters[1]}, Flat ${parameters[2]}, was due on ${dueDate}.\n\nBase rent: ${parameters[5]}\nElectricity: ${parameters[6]}\nWater: ${parameters[7]}\nTotal bill: ${parameters[8]}\nPayments received: ${parameters[9]}\nOutstanding balance: ${parameters[10]}\n\nPlease arrange payment of the outstanding balance. If you have already paid, contact the owner so the records can be updated.\nBhara`,
    });
  }
  return { month, dueDate, overdue: today > dueDate, reminders, issues };
}
export function tenantReminderAttempt(reminder: TenantReminder, logs: NotificationLog[], channel: string, settings: Settings, today: string) {
  if (today <= reminder.dueDate) return null;
  const history = logs.filter((log) => log.channel === channel && log.subject_keys.includes(reminder.key)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const previous = history[0];
  if (!previous) return 1;
  const lastDate = istToday(new Date(previous.sent_at ?? previous.created_at));
  if (lastDate >= today || previous.status === "sending") return null;
  if (!settings.tenant_reminders_repeat && history.some((log) => log.status === "sent")) return null;
  if (previous.status === "failed") return previous.attempts < 31 ? previous.attempts + 1 : null;
  return settings.tenant_reminders_repeat && daysBetween(lastDate, today) >= 3 ? 1 : null;
}
