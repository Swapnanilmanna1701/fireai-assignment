import type { Data, NotificationLog, Settings } from "./types";
import { daysBetween, estimatedLoss, istToday, paidFor, rupees } from "./rules";
export type AlertSubject = {
  key: string;
  text: string;
  repeatDays: number;
  repeat: boolean;
};
export function alertSubjects(
  data: Data,
  settings: Settings,
  today = istToday(),
): AlertSubject[] {
  const result: AlertSubject[] = [];
  const overdue = data.rent_records
    .map((r) => ({ r, balance: r.amount_due - paidFor(r.id, data.payments) }))
    .filter(({ r, balance }) => balance > 0 && r.due_date < today)
    .sort((a, b) => a.r.due_date.localeCompare(b.r.due_date));
  const label = (id: string) => {
    const u = data.units.find((u) => u.id === id);
    return `${data.apartments.find((a) => a.id === u?.apartment_id)?.name ?? "Apartment"} ${u?.flat_number ?? ""}`;
  };
  if (overdue.length) {
    const count = new Set(overdue.map(({ r }) => r.unit_id)).size;
    const total = overdue.reduce((s, x) => s + x.balance, 0);
    result.push({
      key: "overdue",
      repeatDays: settings.overdue_repeat_days,
      repeat: true,
      text:
        `Rent overdue: ${count} units, ${rupees(total)} due.\n` +
        overdue
          .map(({ r, balance }) => {
            const tenancy = data.tenancies.find((t) => t.id === r.tenancy_id);
            const tenant = data.tenants.find(
              (t) => t.id === tenancy?.tenant_id,
            );
            return `${label(r.unit_id)}: ${tenant?.full_name ?? "Resident"}, ${r.month.slice(0, 7)}, ${daysBetween(r.due_date, today)} days late, ${rupees(balance)}.`;
          })
          .join("\n"),
    });
  }
  for (const v of data.vacancies.filter(
    (v) => !v.end_date && daysBetween(v.start_date, today) > 15,
  ))
    result.push({
      key: `vacancy:${v.id}`,
      repeatDays: settings.vacancy_repeat_days,
      repeat: settings.vacancy_repeat,
      text: `Vacant for more than 15 days: ${label(v.unit_id)}, empty since ${v.start_date} (${daysBetween(v.start_date, today)} days). Estimated rent lost ${rupees(estimatedLoss(v.rent_at_start, daysBetween(v.start_date, today)))}.`,
    });
  return result;
}
export function dueSubjects(
  subjects: AlertSubject[],
  logs: NotificationLog[],
  channel: string,
  today: string,
) {
  return subjects.filter((subject) => {
    const previous = logs
      .filter(
        (l) =>
          l.channel === channel &&
          !l.alert_key.startsWith("test:") &&
          l.subject_keys.includes(subject.key),
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    if (!previous) return true;
    const date = istToday(new Date(previous.sent_at ?? previous.created_at));
    if (date >= today) return false;
    if (previous.status === "failed" && previous.attempts < 2) return true;
    if (
      !subject.repeat &&
      logs.some(
        (l) =>
          l.channel === channel &&
          l.status === "sent" &&
          l.subject_keys.includes(subject.key),
      )
    )
      return false;
    return daysBetween(date, today) >= subject.repeatDays;
  });
}
