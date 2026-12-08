import type { SupabaseClient } from "@supabase/supabase-js";
export class AccessError extends Error {
  constructor(public status: 401 | 503, message: string) {
    super(message);
    this.name = "AccessError";
  }
}
// Supabase verifies the user's JWT; no application role or membership is required.
export async function verifyAccess(
  client: SupabaseClient,
  token: string,
) {
  let identity;
  try {
    identity = await client.auth.getUser(token);
  } catch {
    throw new AccessError(
      503,
      "Authentication is temporarily unavailable. Try again.",
    );
  }
  if (identity.error || !identity.data.user) {
    const unavailable =
      identity.error &&
      (!identity.error.status || identity.error.status >= 500);
    throw new AccessError(
      unavailable ? 503 : 401,
      unavailable
        ? "Authentication is temporarily unavailable. Try again."
        : "Your session is invalid or expired. Please sign in again.",
    );
  }
  if (identity.data.user.is_anonymous)
    throw new AccessError(
      401,
      "Please sign in with your email and password.",
    );
  return { user: identity.data.user };
}
