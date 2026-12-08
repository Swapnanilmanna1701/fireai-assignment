"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { changeEmail, changePassword, deletePersonalDetails, loadProfile, readPersonalDetails, savePersonalDetails, type PersonalDetails } from "@/lib/profile";
import { Field } from "./forms";
import { Button } from "./ui/button";
import { Dialog } from "./ui/dialog";

const fields: { name: keyof PersonalDetails; label: string; autoComplete: string; maxLength: number }[] = [
  { name: "fullName", label: "Full name", autoComplete: "name", maxLength: 120 },
  { name: "phone", label: "Phone number", autoComplete: "tel", maxLength: 40 },
  { name: "address", label: "Street address", autoComplete: "street-address", maxLength: 300 },
  { name: "city", label: "City", autoComplete: "address-level2", maxLength: 100 },
  { name: "region", label: "State or region", autoComplete: "address-level1", maxLength: 100 },
  { name: "postalCode", label: "Postal code", autoComplete: "postal-code", maxLength: 20 },
  { name: "country", label: "Country", autoComplete: "country-name", maxLength: 100 },
];

export function ProfileDialog({ client, userId, onClose }: { client: SupabaseClient; userId: string; onClose: () => void }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [detailsVersion, setDetailsVersion] = useState(0);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const feedback = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let active = true;
    mounted.current = true;
    setLoading(true);
    setError("");
    loadProfile(client, userId).then((current) => {
      if (active) setUser(current);
    }).catch((e: Error) => {
      if (active) setError(e.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; mounted.current = false; };
  }, [client, userId, attempt]);

  useEffect(() => { if (error || notice) feedback.current?.focus(); }, [error, notice]);

  async function save(action: () => Promise<User>, success: (updated: User) => string) {
    if (inFlight.current) return false;
    setError("");
    setNotice("");
    if (!navigator.onLine) {
      setError("You are offline. Reconnect before saving your profile.");
      return false;
    }
    inFlight.current = true;
    setBusy(true);
    try {
      const updated = await action();
      if (!mounted.current) return false;
      setUser(updated);
      setNotice(success(updated));
      setConfirmDelete(false);
      return true;
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : "Could not save your profile. Try again.");
      return false;
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function values(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    return new FormData(event.currentTarget);
  }

  const details = user ? readPersonalDetails(user) : null;
  return (
    <Dialog open onClose={() => { if (!inFlight.current) onClose(); }} title="My profile" description="Manage your personal details and account credentials.">
      {(error || notice) && <p ref={feedback} tabIndex={-1} className={error ? "error" : "subtle-box"} role={error ? "alert" : "status"}>{error || notice}</p>}
      {loading ? <p role="status">Loading profile…</p> : !user ? (
        <Button onClick={() => setAttempt((value) => value + 1)}>Retry loading profile</Button>
      ) : (
        <fieldset className="profile-sections" disabled={busy} aria-busy={busy}>
          <form className="form" aria-label="Personal details" key={detailsVersion} onSubmit={async (event) => {
            const input = Object.fromEntries(values(event));
            if (await save(() => savePersonalDetails(client, input), () => "Personal details saved.")) setDetailsVersion((value) => value + 1);
          }}>
            <h3>Personal details</h3>
            <p className="muted">All fields are optional. These details belong to your account.</p>
            <div className="profile-grid">
              {fields.map((field) => (
                <Field key={field.name} label={field.label}>
                  <input name={field.name} type={field.name === "phone" ? "tel" : "text"} autoComplete={field.autoComplete} maxLength={field.maxLength} defaultValue={details![field.name]} />
                </Field>
              ))}
            </div>
            <Button type="submit">Save personal details</Button>
          </form>

          <details>
            <summary>Change email address</summary>
            <form className="form" aria-label="Change email address" key={user.email} onSubmit={(event) => {
              const email = String(values(event).get("email") ?? "");
              void save(() => changeEmail(client, email), (updated) => updated.email?.toLowerCase() === email.trim().toLowerCase()
                ? "Email address updated. Use it the next time you sign in."
                : "Email change requested. Check your old and new inboxes for confirmation links. Keep signing in with your current email until confirmed.");
            }}>
              <p>Current email: {user.email}</p>
              {user.new_email && <p role="status">Pending email: {user.new_email}. Check your inboxes to confirm the change.</p>}
              <Field label="New email address">
                <input name="email" type="email" autoComplete="email" maxLength={254} required defaultValue={user.new_email || user.email} />
              </Field>
              <Button type="submit">Update email</Button>
            </form>
          </details>

          <details>
            <summary>Change password</summary>
            <form className="form" aria-label="Change password" onSubmit={async (event) => {
              const form = event.currentTarget;
              const input = values(event);
              const saved = await save(() => changePassword(client, {
                currentPassword: String(input.get("currentPassword") ?? ""),
                password: String(input.get("password") ?? ""),
                confirmPassword: String(input.get("confirmPassword") ?? ""),
              }), () => "Password updated. Use your new password the next time you sign in.");
              if (saved) form.reset();
            }}>
              <input type="hidden" autoComplete="username" value={user.email ?? ""} readOnly />
              <Field label="Current password"><input name="currentPassword" type="password" autoComplete="current-password" required /></Field>
              <Field label="New password" hint="Use at least 8 characters."><input name="password" type="password" autoComplete="new-password" required /></Field>
              <Field label="Confirm new password"><input name="confirmPassword" type="password" autoComplete="new-password" required /></Field>
              <Button type="submit">Update password</Button>
            </form>
          </details>

          <section aria-label="Delete personal details" className="form">
            <h3>Delete personal details</h3>
            <p>Clear your saved name, phone number, and address. Your login and rental records will stay intact.</p>
            {confirmDelete ? (
              <>
                <p>Delete all saved personal details? This cannot be undone.</p>
                <Button type="button" variant="danger" onClick={async () => {
                  if (await save(() => deletePersonalDetails(client), () => "Personal details deleted.")) setDetailsVersion((value) => value + 1);
                }}>Confirm delete details</Button>
                <Button type="button" variant="secondary" onClick={() => setConfirmDelete(false)}>Cancel deletion</Button>
              </>
            ) : <Button type="button" variant="danger" onClick={() => setConfirmDelete(true)}>Delete personal details</Button>}
          </section>
        </fieldset>
      )}
      {busy && <p role="status">Saving changes…</p>}
    </Dialog>
  );
}
