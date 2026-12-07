import { describe, it, expect, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { verifyAccess } from "../src/lib/auth";
import { can } from "../src/lib/rbac";
import { assertPublicKey } from "../src/lib/public-key";
function client(role: unknown, identityError: unknown = null) {
  const getUser = vi
    .fn()
    .mockResolvedValue({
      data: {
        user: identityError
          ? null
          : {
              id: "user1",
              user_metadata: { role: "owner" },
              app_metadata: { role: "owner" },
            },
      },
      error: identityError,
    });
  const rpc = vi.fn().mockResolvedValue({ data: role, error: null });
  return {
    db: { auth: { getUser }, rpc } as unknown as SupabaseClient,
    getUser,
    rpc,
  };
}
describe("JWT and workspace authorization", () => {
  it("verifies identity before using database permissions", async () => {
    const { db, getUser, rpc } = client("admin");
    expect(await verifyAccess(db, "user-jwt")).toMatchObject({
      role: "admin",
      user: { id: "user1" },
    });
    expect(getUser).toHaveBeenCalledWith("user-jwt");
    expect(rpc).toHaveBeenCalledWith("current_app_role");
  });
  it.each(["expired token", "invalid signature", "wrong issuer"])(
    "rejects %s without looking up roles",
    async (message) => {
      const { db, rpc } = client("owner", { status: 401, message });
      await expect(verifyAccess(db, "bad-token")).rejects.toMatchObject({
        status: 401,
      });
      expect(rpc).not.toHaveBeenCalled();
    },
  );
  it.each([null, "viewer", "service_role", "superadmin"])(
    "denies an unapproved or unknown role: %s",
    async (role) => {
      const { db } = client(role);
      await expect(verifyAccess(db, "jwt")).rejects.toMatchObject({
        status: 403,
      });
    },
  );
  it("ignores forged owner metadata and rejects admin notification actions", async () => {
    const { db } = client("admin");
    await expect(
      verifyAccess(db, "jwt", "notifications"),
    ).rejects.toMatchObject({ status: 403 });
  });
  it("uses current membership again after access is revoked", async () => {
    const { db, rpc } = client("owner");
    await verifyAccess(db, "same-jwt");
    rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(verifyAccess(db, "same-jwt")).rejects.toMatchObject({
      status: 403,
    });
  });
  it("fails closed when role lookup or authentication is unavailable", async () => {
    const { db, rpc, getUser } = client("owner");
    rpc.mockResolvedValueOnce({ data: "owner", error: { code: "XX000" } });
    await expect(verifyAccess(db, "jwt")).rejects.toMatchObject({
      status: 503,
    });
    getUser.mockRejectedValueOnce(new Error("network"));
    await expect(verifyAccess(db, "jwt")).rejects.toMatchObject({
      status: 503,
    });
  });
});
it("keeps owner-only permissions separate from rental operations", () => {
  for (const permission of [
    "settings",
    "notifications",
    "access",
    "backup",
  ] as const) {
    expect(can("admin", permission)).toBe(false);
    expect(can("owner", permission)).toBe(true);
  }
  expect(can("admin", "records")).toBe(true);
  expect(can(null, "records")).toBe(false);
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
