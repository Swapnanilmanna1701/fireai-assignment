import type { Data, NotificationLog, Settings } from "./types";
import { daysBetween, estimatedLoss, history, istToday, monthlyBillRows, rupees, totalBillDueDate } from "./rules";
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
  const overdue = history(data).filter(({ month }) => totalBillDueDate(month) < today)
    .flatMap(({ month }) => monthlyBillRows(data, month).filter((row) => row.available && row.due > 0).map((row) => ({ ...row, month })));
  const label = (id: string) => {
    const u = data.units.find((u) => u.id === id);
    return `${data.apartments.find((a) => a.id === u?.apartment_id)?.name ?? "Apartment"} ${u?.flat_number ?? ""}`;
  };
  if (overdue.length) {
    const count = new Set(overdue.map((row) => row.unit.id)).size;
    const total = overdue.reduce((sum, row) => sum + Math.round(row.due * 100), 0) / 100;
    result.push({
      key: "overdue",
      repeatDays: settings.overdue_repeat_days,
      repeat: true,
      text:
        `Monthly charges overdue: ${count} units, ${rupees(total)} recorded balance due.\n` +
        overdue
          .map((row) => {
            const residents = [...new Set(row.residents.map((item) => item.resident?.full_name ?? "Resident"))].join(" / ");
            return `${label(row.unit.id)}: ${residents || "No rent resident"}, rent ${row.month.slice(0, 7)}, utilities ${row.utilityMonth.slice(0, 7)}, ${daysBetween(totalBillDueDate(row.month), today)} days late, ${rupees(row.due)}${row.complete ? "" : " (utility bills incomplete)"}.`;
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
