import { createRequire } from "node:module";
import { createSign } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Settings } from "./types";
const runtimeRequire = createRequire(import.meta.url);
function required(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not configured`);
  return v;
}
async function checkedFetch(url: string, init: RequestInit) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Object.assign(new Error(`Provider returned HTTP ${r.status}`), { status: r.status });
  return r;
}
export function safePushEndpoint(endpoint: string) {
  try {
    const u = new URL(endpoint);
    return (
      u.protocol === "https:" &&
      u.port === "" &&
      !u.username &&
      !u.password &&
      (u.hostname === "fcm.googleapis.com" ||
        u.hostname === "updates.push.services.mozilla.com" ||
        u.hostname.endsWith(".push.services.mozilla.com") ||
        u.hostname === "web.push.apple.com" ||
        u.hostname.endsWith(".notify.windows.com"))
    );
  } catch {
    return false;
  }
}
export function notificationPreview(message: string, limit = 500) {
  return message.length > limit
    ? `${message.slice(0, limit)}… Open Bhara for all details.`
    : message;
}
export async function sendEmail(to: string, subject: string, message: string, key: string, html?: string) {
    if (process.env.RESEND_API_KEY) {
      const response = await checkedFetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify({
          from: required("EMAIL_FROM"),
          to: [to],
          subject,
          text: message,
          html,
        }),
      });
      const result = await response.json();
      if (typeof result.id !== "string") throw new Error("Provider returned no email receipt");
      return result.id;
    } else {
      let mailer;
      try {
        mailer = runtimeRequire("nodemailer");
      } catch {
        throw new Error("Install nodemailer for SMTP email delivery");
      }
      const transporter = mailer.createTransport({
        host: required("SMTP_HOST"),
        port: Number(process.env.SMTP_PORT ?? 465),
        secure: (process.env.SMTP_PORT ?? "465") === "465",
        auth: { user: required("SMTP_USER"), pass: required("SMTP_PASSWORD") },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });
      const result = await transporter.sendMail({
        from: required("EMAIL_FROM"),
        to: to,
        subject,
        text: message,
        html,
      });
      return typeof result.messageId === "string" ? result.messageId : undefined;
    }
}
export async function deliver(
  channel: string,
  message: string,
  settings: Settings,
  db: SupabaseClient,
  key: string,
) {
  if (channel === "email") {
    if (!settings.notify_email)
      throw new Error("Set the owner notification email");
    await sendEmail(settings.notify_email, "Bhara · Your rental update", message, key);
  } else if (channel === "telegram") {
    if (!settings.telegram_chat_id)
      throw new Error("Set the owner Telegram chat ID");
    const response = await checkedFetch(
      `https://api.telegram.org/bot${required("TELEGRAM_BOT_TOKEN")}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: settings.telegram_chat_id,
          text: notificationPreview(message, 3900),
        }),
      },
    );
    const payload = await response.json();
    if (!payload.ok) throw new Error("Telegram rejected the message");
  } else if (channel === "push") {
    const { data: subscriptions, error } = await db
      .from("push_subscriptions")
      .select("*");
    if (error) throw new Error("Cannot read push subscriptions");
    if (!subscriptions?.length)
      throw new Error("Enable notifications on your phone first");
    const results = await Promise.allSettled(
      subscriptions.map(async (sub) => {
        if (sub.platform === "android") {
          await sendFCM(sub.endpoint, notificationPreview(message));
          return;
        }
        if (!safePushEndpoint(sub.endpoint))
          throw new Error("Unsupported push endpoint");
        let webpush;
        try {
          webpush = runtimeRequire("web-push");
        } catch {
          throw new Error("Install web-push for phone notifications");
        }
        webpush.setVapidDetails(
          required("VAPID_SUBJECT"),
          required("NEXT_PUBLIC_VAPID_PUBLIC_KEY"),
          required("VAPID_PRIVATE_KEY"),
        );
        try {
          await webpush.sendNotification(
            sub.subscription,
            JSON.stringify({
              title: "Bhara · Rental update",
              body: notificationPreview(message),
            }),
            { TTL: 86400, timeout: 15000 },
          );
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            const { error } = await db
              .from("push_subscriptions")
              .delete()
              .eq("id", sub.id);
            if (error) throw new Error("Expired device could not be removed");
          }
          throw new Error(
            status
              ? `Push provider returned HTTP ${status}`
              : "Push delivery failed",
          );
        }
      }),
    );
    const failed = results.filter((r) => r.status === "rejected");
    if (failed.length)
      throw new Error(
        `Push failed for ${failed.length} of ${results.length} devices. Check device registration and push credentials.`,
      );
  }
}
async function sendFCM(token: string, message: string) {
  const account = JSON.parse(required("FIREBASE_SERVICE_ACCOUNT")) as {
    client_email: string;
    private_key: string;
    project_id: string;
  };
  const now = Math.floor(Date.now() / 1000);
  const encode = (v: unknown) =>
    Buffer.from(JSON.stringify(v)).toString("base64url");
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iss: account.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
  const signature = createSign("RSA-SHA256")
    .update(unsigned)
    .sign(account.private_key, "base64url");
  const auth = await checkedFetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
  });
  const credentials = await auth.json();
  await checkedFetch(
    `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${credentials.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: "Bhara · Rental update", body: message },
          android: { notification: { tag: "bhara-update" } },
        },
      }),
    },
  );
}
