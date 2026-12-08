import { defaultSettings, emptyData, type Data } from "../../src/lib/types";

export function reminderData(): Data {
  return structuredClone({ ...emptyData,
    settings: [{ ...defaultSettings, tenant_reminders_enabled: true }],
    apartments: [{ id: "a", name: "Garden Homes" }],
    units: [{ id: "u", apartment_id: "a", flat_number: "001", unit_type: "2BHK", active: true, allotted_rent: 10000, next_rent: null, next_rent_month: null }],
    tenants: [{ id: "t", full_name: "Resident", phone: "+91 98765 43210", email: "resident@example.test", reminder_email: true, reminder_whatsapp: true }],
    tenancies: [{ id: "te", unit_id: "u", tenant_id: "t", start_date: "2025-01-01", end_date: null, rent_amount: 10000, deposit: 0, due_day: 5 }],
    rent_records: [{ id: "r", unit_id: "u", tenancy_id: "te", month: "2025-12-01", amount_due: 10000, due_date: "2025-12-05" }],
    utility_bills: [
      { id: "e", unit_id: "u", month: "2025-12-01", kind: "electricity", amount: 895.01, consumed_units: 123.45, unit_rate: 7.25, paid_on: null, payment_mode: null, payment_note: "", version: 1 },
      { id: "w", unit_id: "u", month: "2025-12-01", kind: "water", amount: 250.50, consumed_units: null, unit_rate: null, paid_on: null, payment_mode: null, payment_note: "", version: 1 },
    ],
  });
}
