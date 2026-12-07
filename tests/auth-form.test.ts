import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authenticate, authErrorMessage, resendConfirmation } from "../src/lib/auth-form";

const input = { email: " owner@example.com ", password: "Password123!", confirmPassword: "Password123!" };
function client() {
  const auth = {
    signUp: vi.fn().mockResolvedValue({ data: { user: { id: "new-user" }, session: null }, error: null }),
    signInWithPassword: vi.fn().mockResolvedValue({ data: { session: { access_token: "user-jwt" } }, error: null }),
    resend: vi.fn().mockResolvedValue({ error: null }),
  };
  return { auth, db: { auth } as unknown as SupabaseClient };
}

describe("email authentication", () => {
  it("registers without accepting role or metadata and waits for email confirmation", async () => {
    const { auth, db } = client();
    const result = await authenticate(db, "signup", { ...input, role: "owner" } as typeof input);
    expect(result).toBe("confirmation");
    expect(auth.signUp).toHaveBeenCalledExactlyOnceWith({ email: "owner@example.com", password: input.password });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });
  it("accepts an automatic signup session without granting workspace membership", async () => {
    const { auth, db } = client();
    auth.signUp.mockResolvedValueOnce({ data: { user: { id: "new-user" }, session: { access_token: "jwt" } }, error: null });
    expect(await authenticate(db, "signup", input)).toBe("signed-in");
  });
  it("does not reveal whether an obfuscated duplicate signup is an existing account", async () => {
    const { auth, db } = client();
    auth.signUp.mockResolvedValueOnce({ data: { user: { identities: [] }, session: null }, error: null });
    expect(await authenticate(db, "signup", input)).toBe("confirmation");
  });
  it("signs in existing accounts without imposing the new signup password minimum", async () => {
    const { auth, db } = client();
    expect(await authenticate(db, "signin", { email: input.email, password: " short " })).toBe("signed-in");
    expect(auth.signInWithPassword).toHaveBeenCalledExactlyOnceWith({ email: "owner@example.com", password: " short " });
  });
  it.each([
    [{ ...input, email: "" }, /valid email/],
    [{ ...input, email: "invalid" }, /valid email/],
    [{ ...input, password: "short" }, /at least 8/],
    [{ ...input, confirmPassword: "different" }, /do not match/],
  ] as const)("rejects invalid registration before contacting Supabase", async (values, message) => {
    const { auth, db } = client();
    await expect(authenticate(db, "signup", values)).rejects.toThrow(message);
    expect(auth.signUp).not.toHaveBeenCalled();
  });
  it("rejects an empty sign-in password before sending a request", async () => {
    const { auth, db } = client();
    await expect(authenticate(db, "signin", { ...input, password: "" })).rejects.toThrow("Enter your password");
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });
  it.each(["signin", "signup"] as const)("handles provider rejection and thrown network failure during %s", async (mode) => {
    const { auth, db } = client();
    const call = mode === "signin" ? auth.signInWithPassword : auth.signUp;
    call.mockResolvedValueOnce({ data: { user: null, session: null }, error: { code: "over_request_rate_limit" } });
    await expect(authenticate(db, mode, input)).rejects.toThrow(/Wait a few minutes/);
    call.mockRejectedValueOnce(new TypeError("Failed to fetch: internal host detail"));
    await expect(authenticate(db, mode, input)).rejects.toThrow(/internet connection/);
  });
  it("does not report successful login when Supabase returns no session", async () => {
    const { auth, db } = client();
    auth.signInWithPassword.mockResolvedValueOnce({ data: { user: null, session: null }, error: null });
    await expect(authenticate(db, "signin", input)).rejects.toThrow(/No session/);
  });
  it("resends only a signup email, validating and trimming the address", async () => {
    const { auth, db } = client();
    await resendConfirmation(db, input.email);
    expect(auth.resend).toHaveBeenCalledExactlyOnceWith({ type: "signup", email: "owner@example.com" });
    await expect(resendConfirmation(db, "bad")).rejects.toThrow(/valid email/);
    expect(auth.resend).toHaveBeenCalledTimes(1);
  });
  it("handles email delivery failure and a rejected resend request", async () => {
    const { auth, db } = client();
    auth.resend.mockResolvedValueOnce({ error: { code: "email_address_not_authorized" } });
    await expect(resendConfirmation(db, input.email)).rejects.toThrow(/delivery is not configured/);
    auth.resend.mockRejectedValueOnce({ name: "AuthRetryableFetchError" });
    await expect(resendConfirmation(db, input.email)).rejects.toThrow(/internet connection/);
  });
});

describe("safe authentication errors", () => {
  it.each([
    ["invalid_credentials", "Incorrect email or password"],
    ["email_not_confirmed", "Confirm your email"],
    ["user_already_exists", "already registered"],
    ["email_exists", "already registered"],
    ["signup_disabled", "Registration is currently disabled"],
    ["email_provider_disabled", "Email authentication is currently disabled"],
    ["weak_password", "stronger password"],
    ["user_banned", "account is unavailable"],
    ["email_address_invalid", "email address cannot be used"],
    ["email_address_not_authorized", "delivery is not configured"],
    ["otp_expired", "invalid or expired"],
    ["over_email_send_rate_limit", "Wait a few minutes"],
    ["over_request_rate_limit", "Wait a few minutes"],
    ["request_timeout", "timed out"],
    ["captcha_failed", "security check"],
  ])("handles %s without displaying provider internals", (code, expected) => {
    expect(authErrorMessage({ code, message: "internal-sensitive-detail" })).toContain(expected);
    expect(authErrorMessage({ code, message: "internal-sensitive-detail" })).not.toContain("internal-sensitive-detail");
  });
  it("handles unknown, unavailable and rate-limited errors safely", () => {
    expect(authErrorMessage({ status: 503 })).toContain("temporarily unavailable");
    expect(authErrorMessage({ status: 429 })).toContain("Wait a few minutes");
    for (const error of [null, "sensitive", new Error("sensitive"), { code: "__proto__", message: "sensitive" }, { code: 42, status: "500" }]) {
      expect(authErrorMessage(error)).toBeTypeOf("string");
      expect(authErrorMessage(error)).not.toContain("sensitive");
    }
  });
});
