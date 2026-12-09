import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TenantReminderSettings } from "../src/components/tenant-reminder-settings";
import { istToday, shiftMonth, totalBillDueDate } from "../src/lib/rules";
import { reminderContactSchema, tenantReminderAttempt, tenantReminderPlan, whatsappRecipient } from "../src/lib/tenant-reminders";
import { defaultSettings, type NotificationLog } from "../src/lib/types";

import { reminderData } from "./fixtures/tenant-reminder";

const plan = (data = reminderData(), today = "2026-01-06") => tenantReminderPlan(data, today);
const log = (changes: Partial<NotificationLog> = {}): NotificationLog => ({ id: "l", alert_key: "k", channel: "tenant_email", subject_keys: [plan().reminders[0].key], status: "sent", attempts: 1, error: null, sent_at: null, created_at: "2026-01-06T04:00:00Z", ...changes });
afterEach(() => vi.useRealTimers());

describe("current rent plus previous-month utility reminders", () => {
  it("uses the billing month's 5th and starts only after the IST deadline", () => {
    expect(shiftMonth("2026-01-31", -1)).toBe("2025-12-01");
    expect(totalBillDueDate("2025-12-01")).toBe("2025-12-05");
    expect(plan(undefined, istToday(new Date("2026-01-05T18:29:59Z"))).overdue).toBe(false);
    expect(plan(undefined, istToday(new Date("2026-01-05T18:30:00Z"))).overdue).toBe(true);
  });
  it("includes all charges and deducts rent and utility payments exactly once", () => {
    const data = reminderData();
    data.payments.push({ id: "p", rent_record_id: "r", amount: 3000, paid_on: "2026-01-02", mode: "cash", reference: "", note: "", voided_at: null, void_reason: null, created_at: "2026-01-02T00:00:00Z" });
    data.utility_bills[1].paid_on = "2026-01-02";
    const notice = plan(data).reminders[0];
    expect(notice).toMatchObject({ baseRent: 10000, electricity: 895.01, water: 250.5, total: 11145.51, paid: 3250.5, due: 7895.01 });
    expect(notice.parameters).toHaveLength(11);
    expect(notice.parameters[3]).toContain("January 2026 (base rent)");
    expect(notice.parameters[3]).toContain("December 2025 (electricity and water)");
    expect(notice.month).toBe("2026-01-01");
    for (const text of ["Garden Homes", "Flat 001", "Base rent:", "Electricity:", "Water:", "Total bill:", "Payments received:", "Outstanding balance:", "2026-01-05"]) expect(notice.text).toContain(text);
    data.payments[0].amount = 10000;
    data.utility_bills[0].paid_on = "2026-01-03";
    expect(plan(data).reminders).toHaveLength(0);
    data.payments[0].voided_at = "2026-01-04T00:00:00Z";
    expect(plan(data).reminders[0].due).toBe(10000);
  });
  it("excludes previous-month rent and current-month utilities without inventing missing amounts", () => {
    const data = reminderData();
    data.rent_records.push({ ...data.rent_records[0], id: "dec", month: "2025-12-01", amount_due: 20000 });
    data.utility_bills.unshift({ ...data.utility_bills[0], id: "jan", month: "2026-01-01", amount: 9999 });
    expect(plan(data).reminders[0].total).toBe(11145.51);
    data.utility_bills.pop();
    expect(plan(data).reminders).toHaveLength(0);
    expect(plan(data).issues[0].reason).toContain("Complete electricity and water");
    data.utility_bills_error = "Unavailable";
    expect(plan(data).reminders).toHaveLength(0);
  });
  it("addresses the billed resident after a move-out, and flags mixed-tenant bills", () => {
    const data = reminderData();
    data.tenancies[0].end_date = "2026-01-20";
    data.tenants.push({ ...data.tenants[0], id: "new", full_name: "New resident" });
    data.tenancies.push({ ...data.tenancies[0], id: "newte", tenant_id: "new", start_date: "2026-01-21", end_date: null });
    expect(plan(data, "2026-01-26").reminders[0].tenant.id).toBe("t");
    data.rent_records.push({ ...data.rent_records[0], id: "r2", tenancy_id: "newte" });
    expect(plan(data).reminders).toHaveLength(0);
    expect(plan(data).issues[0].reason).toContain("ambiguous");
  });
  it("previews recipients and complete amounts without sending anything", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-01-06T04:00:00Z"));
    const html = renderToStaticMarkup(createElement(TenantReminderSettings, { data: reminderData(), onSaved: async () => {} }));
    for (const text of ["Tenant bill reminders", "Preview reminder", "resident@example.test", "Base rent:", "Electricity:", "Water:", "Outstanding balance:"]) expect(html).toContain(text);
    expect(html).not.toContain("Edit recipient");
    expect(html).not.toContain("Save contact details");
    expect(html).not.toContain('class="reminder-issues"');
  });
  it("summarizes blocked reminders in a collapsed, neutral list of at most ten flats", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-01-06T04:00:00Z"));
    const data = reminderData();
    data.utility_bills = [];
    data.units = Array.from({ length: 27 }, (_, i) => ({ ...data.units[0], id: `u${i}`, flat_number: String(i + 1) }));
    data.rent_records = data.units.map((unit, i) => ({ ...data.rent_records[0], id: `r${i}`, unit_id: unit.id }));
    const html = renderToStaticMarkup(createElement(TenantReminderSettings, { data, onSaved: async () => {} }));
    expect(html).toContain('<details class="reminder-issues"><summary>27 flats need details');
    expect(html).not.toContain('class="error"');
    expect(html).not.toContain(' open=""');
    expect(html.match(/class="record-row"/g)).toHaveLength(10);
    expect(html).toContain("December 2025 electricity and water bills");
    expect(html).toContain("Showing 1–10 of 27");
    expect(plan(data).reminders).toHaveLength(0);
    expect(plan(data).issues).toHaveLength(27);
  });
});

describe("reminder eligibility and contacts", () => {
  const attempt = (logs: NotificationLog[], today = "2026-01-07", repeat = false, channel = "tenant_email") => tenantReminderAttempt(plan().reminders[0], logs, channel, { ...defaultSettings, tenant_reminders_repeat: repeat }, today);
  it("waits until after the 5th, deduplicates each channel and sends once by default", () => {
    expect(attempt([], "2026-01-05")).toBeNull();
    expect(attempt([], "2026-01-06")).toBe(1);
    expect(attempt([log()], "2026-01-06")).toBeNull();
    expect(attempt([log()], "2026-01-20")).toBeNull();
    expect(attempt([log()], "2026-01-07", false, "tenant_whatsapp")).toBe(1);
    expect(attempt([log({ subject_keys: ["different-flat"] })])).toBe(1);
  });
  it("retries failures on later days but waits for active deliveries and the repeat cadence", () => {
    expect(attempt([log({ status: "failed" })])).toBe(2);
    expect(attempt([log({ status: "failed", attempts: 2 })])).toBe(3);
    expect(attempt([log({ status: "failed", attempts: 31 })])).toBeNull();
    expect(attempt([log({ status: "sending" })], "2026-01-10")).toBeNull();
    expect(attempt([log()], "2026-01-08", true)).toBeNull();
    expect(attempt([log()], "2026-01-09", true)).toBe(1);
  });
  it("requires explicit channel settings and valid international WhatsApp numbers", () => {
    expect(whatsappRecipient("+91 (98765) 43210")).toBe("+919876543210");
    expect(whatsappRecipient("9876543210")).toBeNull();
    const contact = { phone: "", email: "", reminder_email: false, reminder_whatsapp: false };
    expect(reminderContactSchema.safeParse(contact).success).toBe(true);
    expect(reminderContactSchema.safeParse({ ...contact, reminder_email: true }).success).toBe(false);
    expect(reminderContactSchema.safeParse({ ...contact, phone: "9876543210", reminder_whatsapp: true }).success).toBe(false);
    expect(reminderContactSchema.safeParse({ ...contact, email: "invalid" }).success).toBe(false);
    expect(reminderContactSchema.parse({ ...contact, email: " resident@example.test " }).email).toBe("resident@example.test");
  });
});
