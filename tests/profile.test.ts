import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { changeEmail, changePassword, deletePersonalDetails, loadProfile, readPersonalDetails, savePersonalDetails } from "../src/lib/profile";

const user = { id: "user-1", email: "owner@example.com", user_metadata: { unrelated: "keep" } } as unknown as User;
const details = { fullName: " Owner ", phone: "+91 98765 43210", address: "12 Main Street", city: "Kolkata", region: "West Bengal", postalCode: "700001", country: "India" };
function client() {
  const auth = {
    getUser: vi.fn().mockResolvedValue({ data: { user }, error: null }),
    updateUser: vi.fn().mockImplementation(async (attributes) => ({ data: { user: { ...user, ...attributes, user_metadata: { ...user.user_metadata, ...attributes.data } } }, error: null })),
  };
  return { auth, db: { auth } as unknown as SupabaseClient };
}

describe("personal profile", () => {
  it("reads the verified current account and rejects a changed or anonymous session", async () => {
    const { auth, db } = client();
    expect(await loadProfile(db, user.id)).toEqual(user);
    await expect(loadProfile(db, "another-user")).rejects.toThrow("session has changed");
    auth.getUser.mockResolvedValueOnce({ data: { user: { ...user, is_anonymous: true } }, error: null });
    await expect(loadProfile(db, user.id)).rejects.toThrow("session has changed");
  });

  it("tolerates missing and malformed optional metadata without losing valid fields", () => {
    expect(Object.values(readPersonalDetails(user))).toEqual(Array(7).fill(""));
    expect(readPersonalDetails({ ...user, user_metadata: { bhara_profile: { fullName: " Owner ", phone: { private: true }, city: "Kolkata" } } })).toMatchObject({ fullName: "Owner", phone: "", city: "Kolkata" });
    expect(Object.values(readPersonalDetails({ ...user, user_metadata: { bhara_profile: "bad" } }))).toEqual(Array(7).fill(""));
  });

  it("creates/updates only allowed personal fields and preserves unrelated metadata", async () => {
    const { auth, db } = client();
    const result = await savePersonalDetails(db, { ...details, role: "admin", email: "other@example.com", user_id: "someone-else" });
    expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({ data: { bhara_profile: { ...details, fullName: "Owner" } } });
    expect(result.user_metadata.unrelated).toBe("keep");
    expect(result.email).toBe(user.email);
    expect(readPersonalDetails(result).fullName).toBe("Owner");
  });

  it("deletes only the profile key and permits recreating personal details", async () => {
    const { auth, db } = client();
    const result = await deletePersonalDetails(db);
    expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({ data: { bhara_profile: null } });
    expect(result.user_metadata.unrelated).toBe("keep");
    expect(result.email).toBe(user.email);
    expect(Object.values(readPersonalDetails(result))).toEqual(Array(7).fill(""));
    expect(readPersonalDetails(await savePersonalDetails(db, details)).city).toBe("Kolkata");
  });

  it.each([
    [{ ...details, fullName: "x".repeat(121) }, "Full name"],
    [{ ...details, phone: "not-a-phone" }, "phone number"],
    [{ ...details, address: { invalid: true } }, "string"],
  ])("rejects invalid details before making a request", async (input, message) => {
    const { auth, db } = client();
    expect(() => savePersonalDetails(db, input)).toThrow(message);
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("allows clearing individual fields", async () => {
    const { auth, db } = client();
    await savePersonalDetails(db, { ...details, fullName: "   ", phone: "" });
    expect(auth.updateUser.mock.calls[0][0].data.bhara_profile).toMatchObject({ fullName: "", phone: "" });
  });

  it("keeps provider errors private for reads, writes and deletes", async () => {
    const { auth, db } = client();
    auth.getUser.mockRejectedValueOnce({ name: "TypeError", message: "secret" });
    await expect(loadProfile(db, user.id)).rejects.toThrow("internet connection");
    auth.updateUser.mockResolvedValueOnce({ data: { user: null }, error: { status: 429, message: "secret" } });
    await expect(savePersonalDetails(db, details)).rejects.toThrow("Too many attempts");
    auth.updateUser.mockRejectedValueOnce(new Error("secret"));
    await expect(deletePersonalDetails(db)).rejects.toThrow("Could not complete authentication");
    auth.updateUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    await expect(deletePersonalDetails(db)).rejects.toThrow("session has expired");
  });
});

describe("profile credentials", () => {
  it("validates and updates the login email through Auth, not metadata", async () => {
    const { auth, db } = client();
    expect(() => changeEmail(db, "bad-email")).toThrow("valid email");
    expect(auth.updateUser).not.toHaveBeenCalled();
    await changeEmail(db, " new@example.com ");
    expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({ email: "new@example.com" });
  });

  it("preserves a pending email change until Supabase confirms it", async () => {
    const { auth, db } = client();
    auth.updateUser.mockResolvedValueOnce({ data: { user: { ...user, new_email: "pending@example.com" } }, error: null });
    const result = await changeEmail(db, "pending@example.com");
    expect(result.email).toBe(user.email);
    expect(result.new_email).toBe("pending@example.com");
  });

  it("rejects short, mismatched or unchanged passwords before sending credentials", async () => {
    const { auth, db } = client();
    const input = { currentPassword: "OldPassword!", password: "NewPassword!", confirmPassword: "NewPassword!" };
    expect(() => changePassword(db, { ...input, currentPassword: "" })).toThrow("current password");
    expect(() => changePassword(db, { ...input, password: "short" })).toThrow("8 characters");
    expect(() => changePassword(db, { ...input, confirmPassword: "mismatch" })).toThrow("do not match");
    expect(() => changePassword(db, { ...input, currentPassword: input.password })).toThrow("different");
    expect(auth.updateUser).not.toHaveBeenCalled();
    await changePassword(db, input);
    expect(auth.updateUser).toHaveBeenCalledExactlyOnceWith({ password: input.password, current_password: input.currentPassword });
  });

  it.each([
    ["email_exists", "email address cannot be used"],
    ["same_password", "different"],
    ["weak_password", "stronger password"],
    ["invalid_credentials", "current password is incorrect"],
    ["reauthentication_needed", "Sign out and sign in again"],
    ["session_not_found", "session has expired"],
  ])("handles %s safely", async (code, message) => {
    const { auth, db } = client();
    auth.updateUser.mockResolvedValueOnce({ data: { user: null }, error: { code, status: code === "invalid_credentials" ? 401 : 400, message: "secret" } });
    await expect(changeEmail(db, "new@example.com")).rejects.toThrow(message);
  });
});
