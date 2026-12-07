import { createClient } from "@supabase/supabase-js";
import { verifyAccess } from "./auth";
import { AccessError, type Permission } from "./rbac";
export async function authorizeRequest(
  request: Request,
  permission: Permission,
) {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer ([^\s]+)$/i.exec(header);
  if (!match || match[1].length > 8192)
    throw new AccessError(401, "A valid Bearer access token is required.");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key)
    throw new AccessError(503, "Authentication is not configured.");
  const client = createClient(url, key, {
    global: { headers: { Authorization: `Bearer ${match[1]}` } },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return { client, ...(await verifyAccess(client, match[1], permission)) };
}
