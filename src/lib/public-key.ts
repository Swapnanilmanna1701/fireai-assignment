// This only prevents publishing a misplaced secret; it does not authenticate users.
export function assertPublicKey(key: string | undefined) {
  if (!key) return;
  if (key.startsWith("sb_publishable_")) return;
  try {
    const parts = key.split(".");
    if (parts.length === 3) {
      const payload = JSON.parse(
        atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")),
      );
      if (payload.role === "anon") return;
    }
  } catch {
    /* Invalid configuration is rejected below. */
  }
  throw new Error(
    "Use a Supabase publishable or legacy anon key in NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY / NEXT_PUBLIC_SUPABASE_ANON_KEY. User JWTs, signing secrets and service-role keys must not be public.",
  );
}
