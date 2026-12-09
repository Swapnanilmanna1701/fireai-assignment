export type Apartment = { id: string; name: string };
export type Unit = {
  id: string;
  apartment_id: string;
  flat_number: string;
  unit_type: string;
  resident_count?: number | null;
  allotted_rent: number;
  next_rent: number | null;
  next_rent_month: string | null;
  active: boolean;
};
export type Tenant = {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  reminder_email?: boolean;
  reminder_whatsapp?: boolean;
};
export type Tenancy = {
  id: string;
  unit_id: string;
  tenant_id: string;
  start_date: string;
  end_date: string | null;
  rent_amount: number;
  deposit: number;
  due_day: number;
};
export type Vacancy = {
  id: string;
  unit_id: string;
  start_date: string;
  end_date: string | null;
  flagged_at: string | null;
  rent_at_start: number;
  days_vacant: number | null;
  estimated_loss: number | null;
};
export type RentRecord = {
  id: string;
  tenancy_id: string;
  unit_id: string;
  month: string;
  amount_due: number;
  due_date: string;
};
export type Payment = {
  id: string;
  rent_record_id: string;
  amount: number;
  paid_on: string;
  mode: "cash" | "upi" | "bank";
  reference: string;
  note: string;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
};
export type Settings = {
  id: number;
  due_day: number;
  overdue_repeat_days: number;
  vacancy_repeat_days: number;
  vacancy_repeat: boolean;
  alert_time: string;
  email_enabled: boolean;
  push_enabled: boolean;
  telegram_enabled: boolean;
  notify_email: string;
  telegram_chat_id: string;
  electricity_rate?: number | null;
  tenant_reminders_enabled?: boolean;
  tenant_reminders_repeat?: boolean;
  email_scheduler_checked_at?: string | null;
};
export type UtilityKind = "electricity" | "water";
export type UtilityBill = {
  id: string;
  unit_id: string;
  kind: UtilityKind;
  month: string;
  consumed_units: number | null;
  unit_rate: number | null;
  amount: number;
  paid_on: string | null;
  payment_mode: "cash" | "upi" | "bank" | null;
  payment_note: string;
  version: number;
};
export type NotificationLog = {
  id: string;
  alert_key: string;
  channel: string;
  status: "sending" | "sent" | "failed";
  subject_keys: string[];
  sent_at: string | null;
  created_at: string;
  error: string | null;
  attempts: number;
  recipient_tenant_id?: string | null;
  recipient_unit_id?: string | null;
  billing_month?: string | null;
  provider_message_id?: string | null;
};
export type AuditEntry = {
  id: string;
  actor: string | null;
  table_name: string;
  row_id: string;
  action: string;
  at: string;
  before_data: unknown;
  after_data: unknown;
};
export type Data = {
  apartments: Apartment[];
  units: Unit[];
  tenants: Tenant[];
  tenancies: Tenancy[];
  vacancies: Vacancy[];
  rent_records: RentRecord[];
  payments: Payment[];
  utility_bills: UtilityBill[];
  utility_bills_error?: string;
  settings: Settings[];
  notification_log: NotificationLog[];
  audit_log: AuditEntry[];
};
export const defaultSettings: Settings = {
  id: 1,
  due_day: 5,
  overdue_repeat_days: 3,
  vacancy_repeat_days: 7,
  vacancy_repeat: true,
  alert_time: "09:30",
  email_enabled: true,
  push_enabled: true,
  telegram_enabled: false,
  notify_email: "",
  telegram_chat_id: "",
};
export const emptyData: Data = {
  apartments: [],
  units: [],
  tenants: [],
  tenancies: [],
  vacancies: [],
  rent_records: [],
  payments: [],
  utility_bills: [],
  settings: [],
  notification_log: [],
  audit_log: [],
};
