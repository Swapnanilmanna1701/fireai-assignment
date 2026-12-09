"use client";
import { useState } from "react";
import type { Data, Tenant } from "@/lib/types";
import { reminderContactSchema, tenantReminderPlan, whatsappRecipient } from "@/lib/tenant-reminders";
import { monthLabel, shiftMonth } from "@/lib/rules";
import { rpc } from "@/lib/supabase";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";
import { PaginatedList } from "./ui/paginated-list";
import { Field, Form } from "./forms";

export function TenantReminderContactForm({ tenant, onSaved }: { tenant: Tenant; onSaved: () => Promise<void> }) {
  return <Form label="Save contact details" onSubmit={async (form) => {
    const parsed = reminderContactSchema.safeParse({ phone: form.get("phone"), email: form.get("email"), reminder_email: form.get("reminder_email") === "on", reminder_whatsapp: form.get("reminder_whatsapp") === "on" });
    if (!parsed.success) throw new Error(parsed.error.issues.map((issue) => issue.message).join("; "));
    await rpc("save_tenant_reminder_contact", { p_tenant: tenant.id, p_phone: parsed.data.phone, p_email: parsed.data.email, p_email_enabled: parsed.data.reminder_email, p_whatsapp_enabled: parsed.data.reminder_whatsapp });
    await onSaved();
  }}>
    <p>{tenant.full_name}</p>
    <Field label="Phone / WhatsApp number" hint="Include country code for WhatsApp, for example +919876543210."><input name="phone" type="tel" maxLength={30} defaultValue={tenant.phone} /></Field>
    <Field label="Tenant email" hint="Manual email alerts and automatic email reminders use this saved address."><input name="email" type="email" maxLength={254} defaultValue={tenant.email ?? ""} /></Field>
    <label className="checkbox-row"><input type="checkbox" name="reminder_email" defaultChecked={tenant.reminder_email ?? false} />Send rent reminders by email</label>
    <label className="checkbox-row"><input type="checkbox" name="reminder_whatsapp" defaultChecked={tenant.reminder_whatsapp ?? false} />Tenant has agreed to receive rent reminders on WhatsApp</label>
    <p className="muted">These switches control automatic reminders. You can save an email address and send manual email alerts without enabling automatic reminders.</p>
  </Form>;
}

export function TenantReminderSettings({ data, onSaved }: { data: Data; onSaved: () => Promise<void> }) {
  const [contact, setContact] = useState<Tenant | null>(null);
  const settings = data.settings[0];
  const plan = tenantReminderPlan(data);
  return <section className="panel" aria-label="Tenant bill reminders">
    <h2>Tenant bill reminders</h2>
    <p className="muted">This month’s full base rent plus the previous month’s electricity and water is due on the 5th of this month. Automatic reminders start on the 6th, at the daily scheduled run (09:30 IST by default). Connect the email and WhatsApp providers and set recipient contacts before enabling.</p>
    <Form label="Save tenant reminder settings" onSubmit={async (form) => {
      await rpc("save_tenant_reminder_settings", { p_enabled: form.get("enabled") === "on", p_repeat: form.get("repeat") === "on" });
      await onSaved();
    }}>
      <label className="checkbox-row"><input name="enabled" type="checkbox" defaultChecked={settings?.tenant_reminders_enabled ?? false} />Enable automatic tenant reminders</label>
      <label className="checkbox-row"><input name="repeat" type="checkbox" defaultChecked={settings?.tenant_reminders_repeat ?? false} />Repeat every 3 days while unpaid</label>
      <p className="muted">Otherwise, send once after the deadline. Failed submissions retry on a later daily run. Test alerts only contact the owner.</p>
    </Form>
    <h3>{monthLabel(plan.month)} · Due {plan.dueDate}</h3>
    {!plan.overdue && <p>No overdue reminders will be sent before the 6th.</p>}
    {plan.reminders.map((reminder) => <div className="record-row" key={reminder.key}>
      <div><strong>{reminder.tenant.full_name} · {reminder.apartment} · Flat {reminder.flat}</strong>
        <small>Email: {reminder.tenant.reminder_email && reminder.tenant.email ? reminder.tenant.email : "not enabled"}</small>
        <small>WhatsApp: {reminder.tenant.reminder_whatsapp && whatsappRecipient(reminder.tenant.phone) ? reminder.tenant.phone : "not enabled"}</small>
        <details><summary>Preview reminder</summary><p className="reminder-preview">{reminder.text}</p></details>
      </div>
      <Button variant="secondary" onClick={() => setContact(reminder.tenant)}>Edit recipient</Button>
    </div>)}
    {plan.issues.length > 0 && <details className="reminder-issues">
      <summary>{plan.issues.length} {plan.issues.length === 1 ? "flat needs" : "flats need"} details before reminders can be sent</summary>
      <p className="muted">Review the affected flats below. For {monthLabel(plan.month)} reminders, enter {monthLabel(shiftMonth(plan.month, -1))} electricity and water bills in Utilities, including ₹0 when there is no charge. Check recipient details in Tenants if needed.</p>
      <PaginatedList key={plan.month} items={plan.issues} label="Reminder issues">{(issues) => issues.map((issue) => <div className="record-row" key={issue.unitId}>
        <div><strong>{issue.label}</strong><small>{issue.reason}</small></div>
      </div>)}</PaginatedList>
    </details>}
    {!plan.reminders.length && !plan.issues.length && <p>No unpaid bills for the current billing month.</p>}
    <Dialog open={!!contact} onClose={() => setContact(null)} title="Edit tenant contact">
      {contact && <TenantReminderContactForm tenant={contact} onSaved={async () => { setContact(null); await onSaved(); }} />}
    </Dialog>
  </section>;
}
