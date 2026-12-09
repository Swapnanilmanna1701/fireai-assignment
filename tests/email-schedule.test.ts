import { afterEach, expect, it, vi } from "vitest";
import { emailScheduleSchema, scheduledTime } from "../src/lib/email-schedule";
afterEach(() => vi.useRealTimers());
it("interprets the owner's date and time in IST regardless of browser timezone", () => {
  expect(scheduledTime("2026-12-10", "09:30")).toBe("2026-12-10T04:00:00.000Z");
  expect(scheduledTime("2026-12-10", "00:15")).toBe("2026-12-09T18:45:00.000Z");
});
it("accepts future overdue schedules and rejects past, invalid, premature and distant dates", () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-03T04:00:00Z"));
  const input = { month: "2026-12-01", date: "2026-12-06", time: "09:30" };
  expect(emailScheduleSchema.safeParse(input).success).toBe(true);
  for (const changes of [{ date: "2026-12-02" }, { date: "2026-12-05" }, { date: "2026-02-30" }, { date: "2028-01-01" }, { time: "24:00" }, { time: "9:30" }, { month: "2027-01-01" }, { month: "2026-12-02" }])
    expect(emailScheduleSchema.safeParse({ ...input, ...changes }).success).toBe(false);
});
