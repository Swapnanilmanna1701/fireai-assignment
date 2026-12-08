import type { SupabaseClient, User, UserAttributes } from "@supabase/supabase-js";
import { z } from "zod";
import { authErrorMessage } from "./auth-form";

const text = (label: string, max: number) => z.string().trim().max(max, `${label} must be ${max} characters or fewer.`);
export const personalDetailsSchema = z.object({
  fullName: text("Full name", 120),
  phone: text("Phone number", 40).refine(
    (value) => !value || (/^\+?[\d\s().-]+$/.test(value) && value.replace(/\D/g, "").length >= 6),
    "Enter a valid phone number, including the country code if needed.",
  ),
  address: text("Street address", 300),
  city: text("City", 100),
  region: text("State or region", 100),
  postalCode: text("Postal code", 20),
  country: text("Country", 100),
});
export type PersonalDetails = z.infer<typeof personalDetailsSchema>;

export function readPersonalDetails(user: User): PersonalDetails {
  const metadata: unknown = user.user_metadata?.bhara_profile;
  const source = metadata && typeof metadata === "object" ? metadata as Record<string, unknown> : {};
  return Object.fromEntries(Object.entries(personalDetailsSchema.shape).map(([key, schema]) => {
    const parsed = schema.safeParse(source[key]);
    return [key, parsed.success ? parsed.data : ""];
  })) as PersonalDetails;
}

function profileError(error: unknown) {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  if (code === "email_exists" || code === "user_already_exists") return "That email address cannot be used. Try another address.";
  if (code === "same_password") return "Choose a password different from your current password.";
  if (code === "reauthentication_needed" || code === "reauthentication_not_valid") return "Sign out and sign in again before changing your password.";
  if (code === "invalid_credentials") return "Your current password is incorrect. Try again.";
  if (code === "session_not_found" || code === "refresh_token_not_found" || (error && typeof error === "object" && "status" in error && error.status === 401))
    return "Your session has expired. Sign in again before saving your profile.";
  return authErrorMessage(error);
}

async function updateUser(client: SupabaseClient, attributes: UserAttributes): Promise<User> {
  let result;
  try {
    result = await client.auth.updateUser(attributes);
  } catch (error) {
    throw new Error(profileError(error));
  }
  if (result.error) throw new Error(profileError(result.error));
  if (!result.data.user) throw new Error("Your session has expired. Sign in again before saving your profile.");
  return result.data.user;
}

export async function loadProfile(client: SupabaseClient, userId: string): Promise<User> {
  let result;
  try {
    result = await client.auth.getUser();
  } catch (error) {
    throw new Error(profileError(error));
  }
  if (result.error) throw new Error(profileError(result.error));
  if (!result.data.user || result.data.user.id !== userId || result.data.user.is_anonymous)
    throw new Error("Your session has changed. Close this window and sign in again.");
  return result.data.user;
}

export function savePersonalDetails(client: SupabaseClient, input: unknown) {
  const parsed = personalDetailsSchema.safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  // Auth merges top-level metadata; send only our key to preserve unrelated metadata.
  return updateUser(client, { data: { bhara_profile: parsed.data } });
}

export function deletePersonalDetails(client: SupabaseClient) {
  return updateUser(client, { data: { bhara_profile: null } });
}

export function changeEmail(client: SupabaseClient, email: string) {
  const parsed = z.string().trim().max(254).pipe(z.email("Enter a valid email address.")).safeParse(email);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  return updateUser(client, { email: parsed.data });
}

export function changePassword(client: SupabaseClient, input: { currentPassword: string; password: string; confirmPassword: string }) {
  const parsed = z.object({
    currentPassword: z.string().min(1, "Enter your current password."),
    password: z.string().min(8, "Use at least 8 characters for your new password."),
    confirmPassword: z.string(),
  }).refine((value) => value.password === value.confirmPassword, "Passwords do not match.")
    .refine((value) => value.password !== value.currentPassword, "Choose a password different from your current password.")
    .safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  return updateUser(client, { password: parsed.data.password, current_password: parsed.data.currentPassword });
}
