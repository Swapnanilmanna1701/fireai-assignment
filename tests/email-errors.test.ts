import { expect, it } from "vitest";
import { emailFailureMessage } from "../src/lib/email-errors";

it.each([
  ["EAUTH", "authentication failed"],
  ["EDNS", "hostname lookup failed"],
  ["ECONNECTION", "SMTP connection failed"],
  ["ESOCKET", "SMTP connection failed"],
  ["ETIMEDOUT", "timed out"],
  ["ETLS", "TLS negotiation failed"],
  ["EENVELOPE", "sender or recipient"],
  ["EMESSAGE", "could not submit the message"],
])("explains %s without exposing provider messages", (code, text) => {
  const error = Object.assign(new Error("private-password private-tenant@example.test"), { code, response: "private SMTP transcript" });
  const message = emailFailureMessage(error);
  expect(message).toContain(text);
  expect(message).toContain(code);
  expect(message).toContain("before retrying");
  expect(message).not.toContain("private");
});
it.each(["EMAIL_FROM", "SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"])("identifies missing %s without its value", (name) => {
  expect(emailFailureMessage(new Error(`${name} is not configured`))).toContain(`${name} is missing on this server`);
});
it.each([401, 403, 429, 503])("identifies Resend HTTP %s and explains SMTP precedence", (status) => {
  const message = emailFailureMessage({ status, message: "private provider body" });
  expect(message).toContain(`Resend rejected the request (HTTP ${status})`);
  expect(message).toContain("RESEND_API_KEY selects Resend instead of Gmail SMTP");
  expect(message).not.toContain("private");
});
it("handles unavailable dependencies, timeouts and missing receipts", () => {
  expect(emailFailureMessage(new Error("Install nodemailer for SMTP email delivery"))).toContain("could not load nodemailer");
  expect(emailFailureMessage({ name: "TimeoutError", message: "private response" })).toContain("timed out");
  expect(emailFailureMessage(new Error("Provider returned no email receipt"))).toContain("no email receipt");
});
it.each([null, undefined, "private-password", new Error("private-password"), { code: "private-code", status: "private-status" }, { code: "__proto__", status: Infinity }, new Error("SMTP_PASSWORD is not configured: private-password")])("keeps unrecognized errors private: %j", (error) => {
  expect(emailFailureMessage(error)).toBe("Email submission could not be confirmed. Check mail settings. Check the sender's Sent folder or provider activity before retrying.");
});
