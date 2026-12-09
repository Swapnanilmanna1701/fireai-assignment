import { z } from "zod";
import { dateSchema } from "./validation";
import { istToday, monthOf } from "./rules";

export const emailScheduleSchema = z.object({
  month: dateSchema.refine((value) => value.endsWith("-01") && value >= "2000-01-01" && value <= monthOf(istToday()), "Choose a current or past billing month."),
  date: dateSchema,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a valid time."),
}).superRefine((value, context) => {
  const timestamp = Date.parse(`${value.date}T${value.time}:00+05:30`);
  if (!Number.isFinite(timestamp) || timestamp <= Date.now() || timestamp > Date.now() + 366 * 86400000)
    context.addIssue({ code: "custom", message: "Choose a future date and time within one year.", path: ["date"] });
  if (value.date <= `${value.month.slice(0, 7)}-05`)
    context.addIssue({ code: "custom", message: "Overdue emails can be scheduled from the 6th of the billing month.", path: ["date"] });
});
export const scheduledTime = (date: string, time: string) => new Date(`${date}T${time}:00+05:30`).toISOString();
export type ScheduledTenantEmail = {
  id: string; batch_id: string; unit_id: string; tenant_id: string; billing_month: string; scheduled_at: string;
  status: "pending" | "sending" | "sent" | "failed" | "skipped" | "cancelled";
  error: string | null;
};
