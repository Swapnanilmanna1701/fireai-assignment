import type { SupabaseClient } from "@supabase/supabase-js";
import { AccessError, can, isAppRole, type Permission } from "./rbac";
// Identity is verified by Supabase; permissions come from current database membership.
export async function verifyAccess(
  client: SupabaseClient,
  token: string,
  permission: Permission = "records",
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
  let membership;
  try {
    membership = await client.rpc("current_app_role");
  } catch {
    throw new AccessError(503, "Could not verify workspace access. Try again.");
  }
  if (membership.error)
    throw new AccessError(
      membership.error.code === "42501" ? 403 : 503,
      "Could not verify workspace access. Check the database migration and try again.",
    );
  if (!isAppRole(membership.data))
    throw new AccessError(
      403,
      "This account does not have access to this workspace. Ask the owner to grant access.",
    );
  if (!can(membership.data, permission))
    throw new AccessError(403, "Your role does not allow this action.");
  return { user: identity.data.user, role: membership.data };
}
