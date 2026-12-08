import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

export type AuthMode = "signin" | "signup";
const emailSchema = z.string().trim().pipe(z.email("Enter a valid email address."));
const credentialsSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password."),
});
const signupSchema = credentialsSchema.extend({
  password: z.string().min(8, "Use at least 8 characters for your password."),
  confirmPassword: z.string(),
}).refine((value) => value.password === value.confirmPassword, {
  message: "Passwords do not match.",
  path: ["confirmPassword"],
});

const messages: Record<string, string> = {
  invalid_credentials: "Incorrect email or password. Check your details and try again.",
  email_not_confirmed: "Confirm your email before signing in. Check your inbox or resend the confirmation email below.",
  user_already_exists: "Could not create this account. If you already registered, sign in or resend your confirmation email.",
  email_exists: "Could not create this account. If you already registered, sign in or resend your confirmation email.",
  signup_disabled: "Registration is currently disabled. Contact the workspace owner.",
  email_provider_disabled: "Email authentication is currently disabled. Contact the workspace owner.",
  weak_password: "Choose a stronger password: use a longer, unique password with uppercase and lowercase letters, numbers, and symbols.",
  user_banned: "This account is unavailable. Contact the workspace owner.",
  email_address_invalid: "This email address cannot be used. Check it or use another address.",
  email_address_not_authorized: "Confirmation email delivery is not configured for this address. Contact the workspace owner.",
  otp_expired: "This confirmation link is invalid or expired. Request a new confirmation email below.",
  captcha_failed: "The security check could not be completed. Contact the workspace owner.",
  validation_failed: "Check your email and password, then try again.",
  request_timeout: "The request timed out. Check your connection and try again.",
};

export function authErrorMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const details = error as { code?: unknown; status?: unknown; name?: unknown };
    const code = typeof details.code === "string" ? details.code : undefined;
    const status = typeof details.status === "number" ? details.status : undefined;
    const name = details.name;
    if (status === 429 || code?.startsWith("over_"))
      return "Too many attempts or emails. Wait a few minutes before trying again.";
    if (code && Object.hasOwn(messages, code)) return messages[code];
    if (status && status >= 500)
      return "Authentication is temporarily unavailable. Try again shortly. If this continues, contact the workspace owner.";
    if (name === "AuthRetryableFetchError" || name === "TypeError")
      return "Could not reach authentication. Check your internet connection and try again.";
  }
  // Provider messages may contain internal details; unknown failures use safe copy.
  return "Could not complete authentication. Try again. If this continues, contact the workspace owner.";
}

export async function authenticate(
  client: SupabaseClient,
  mode: AuthMode,
  input: { email: string; password: string; confirmPassword?: string },
) {
  const parsed = (mode === "signup" ? signupSchema : credentialsSchema).safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  const { email, password } = parsed.data;
  let result;
  try {
    // Supabase manages account creation and email confirmation.
    result = mode === "signup"
      ? await client.auth.signUp({ email, password })
      : await client.auth.signInWithPassword({ email, password });
  } catch (error) {
    throw new Error(authErrorMessage(error));
  }
  if (result.error) throw new Error(authErrorMessage(result.error));
  if (result.data.session) return "signed-in";
  if (mode === "signup" && result.data.user) return "confirmation";
  throw new Error("No session was created. Please try signing in again.");
}

export async function resendConfirmation(client: SupabaseClient, email: string) {
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  let result;
  try {
    result = await client.auth.resend({ type: "signup", email: parsed.data });
  } catch (error) {
    throw new Error(authErrorMessage(error));
  }
  if (result.error) throw new Error(authErrorMessage(result.error));
}
