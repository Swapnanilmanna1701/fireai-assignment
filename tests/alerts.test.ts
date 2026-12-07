import { describe, it, expect } from "vitest";
import {
  alertSubjects,
  dueSubjects,
  type AlertSubject,
} from "../src/lib/alerts";
import {
  defaultSettings,
  emptyData,
  type NotificationLog,
} from "../src/lib/types";
import {
  safePushEndpoint,
  notificationPreview,
} from "../src/lib/notifications";
const subject: AlertSubject = {
  key: "overdue",
  text: "Test overdue",
  repeatDays: 3,
  repeat: true,
};
const log: NotificationLog = {
  id: "1",
  alert_key: "daily:email:2026-01-06",
  channel: "email",
  subject_keys: ["overdue"],
  status: "sent",
  sent_at: "2026-01-06T04:00:00Z",
  created_at: "2026-01-06T04:00:00Z",
  error: null,
  attempts: 1,
};
describe("alert scheduling", () => {
  it("skips reruns and repeats after the interval, even when a job day is missed", () => {
    expect(dueSubjects([subject], [log], "email", "2026-01-06")).toEqual([]);
    expect(dueSubjects([subject], [log], "email", "2026-01-08")).toEqual([]);
    expect(dueSubjects([subject], [log], "email", "2026-01-10")).toEqual([
      subject,
    ]);
  });
  it("handles failures per channel and retries once next day", () => {
    const failed = { ...log, status: "failed" as const, sent_at: null };
    expect(
      dueSubjects([subject], [failed], "email", "2026-01-07"),
    ).toHaveLength(1);
    expect(
      dueSubjects(
        [subject],
        [{ ...failed, attempts: 2 }],
        "email",
        "2026-01-07",
      ),
    ).toHaveLength(0);
    expect(dueSubjects([subject], [log], "push", "2026-01-06")).toHaveLength(1);
  });
  it("does not repeat a delivered vacancy alert when repeats are off", () => {
    expect(
      dueSubjects(
        [{ ...subject, repeat: false }],
        [log],
        "email",
        "2026-02-01",
      ),
    ).toEqual([]);
  });
  it("omits paid records and closed vacancies", () => {
    expect(alertSubjects(emptyData, defaultSettings, "2026-01-17")).toEqual([]);
  });
  it("bounds push messages so a long arrears list fits provider limits", () => {
    expect(notificationPreview("x".repeat(10000)).length).toBeLessThan(600);
    expect(notificationPreview("Short update")).toBe("Short update");
  });
  it("blocks private or untrusted push endpoints", () => {
    expect(safePushEndpoint("https://fcm.googleapis.com/fcm/send/test")).toBe(
      true,
    );
    expect(safePushEndpoint("https://localhost/push")).toBe(false);
    expect(
      safePushEndpoint("https://fcm.googleapis.com.evil.example/push"),
    ).toBe(false);
    expect(safePushEndpoint("http://fcm.googleapis.com/push")).toBe(false);
    expect(safePushEndpoint("https://fcm.googleapis.com:8080/push")).toBe(
      false,
    );
  });
});
