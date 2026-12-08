import { describe, it, expect, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { verifyAccess } from "../src/lib/auth";
import { assertPublicKey } from "../src/lib/public-key";
function client(identityError: unknown = null) {
  const getUser = vi.fn().mockResolvedValue({
    data: { user: identityError ? null : { id: "user1", is_anonymous: false, user_metadata: {} } },
    error: identityError,
  });
  const rpc = vi.fn().mockRejectedValue(new Error("Role RPCs must never run"));
  return { db: { auth: { getUser }, rpc } as unknown as SupabaseClient, getUser, rpc };
}
describe("standard Supabase authentication", () => {
  it("accepts a verified user without any membership or role lookup", async () => {
    const { db, getUser, rpc } = client();
    expect(await verifyAccess(db, "user-jwt")).toMatchObject({ user: { id: "user1" } });
    expect(getUser).toHaveBeenCalledWith("user-jwt");
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each(["expired token", "invalid signature", "wrong issuer"])("rejects %s", async (message) => {
    const { db, rpc } = client({ status: 401, message });
    await expect(verifyAccess(db, "bad-token")).rejects.toMatchObject({ status: 401 });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("rejects a deleted or missing user even when no error is returned", async () => {
    const { db, getUser } = client();
    getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    await expect(verifyAccess(db, "jwt")).rejects.toMatchObject({ status: 401 });
  });
  it("does not treat Supabase anonymous Auth sessions as email accounts", async () => {
    const { db, getUser } = client();
    getUser.mockResolvedValueOnce({ data: { user: { id: "anon", is_anonymous: true } }, error: null });
    await expect(verifyAccess(db, "jwt")).rejects.toMatchObject({ status: 401 });
  });
  it("fails closed when authentication is unavailable", async () => {
    const { db, getUser } = client({ status: 503 });
    await expect(verifyAccess(db, "jwt")).rejects.toMatchObject({ status: 503 });
    getUser.mockRejectedValueOnce(new Error("network"));
    await expect(verifyAccess(db, "jwt")).rejects.toMatchObject({ status: 503 });
  });
});
it("refuses signing secrets, service-role keys and user JWTs in public configuration", () => {
  const token = (role: string) =>
    `header.${btoa(JSON.stringify({ role }))}.signature`;
  expect(() => assertPublicKey("sb_publishable_test")).not.toThrow();
  expect(() => assertPublicKey(token("anon"))).not.toThrow();
  for (const key of [
    "sb_secret_test",
    "jwt-signing-secret",
    token("service_role"),
    token("authenticated"),
  ])
    expect(() => assertPublicKey(key)).toThrow(/must not be public/);
});
