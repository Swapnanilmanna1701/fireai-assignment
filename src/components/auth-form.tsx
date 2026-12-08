"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { authenticate, authErrorMessage, resendConfirmation, type AuthMode } from "@/lib/auth-form";
import { supabase } from "@/lib/supabase";
import { Field } from "./forms";
import { Button } from "./ui/button";

const confirmationNotice = "For a new account, open the confirmation link in your inbox or spam folder before signing in. Already registered? Sign in with your existing password. If the email is missing, use Resend confirmation email below.";

export function AuthForm({ message = "" }: { message?: string }) {
  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [error, setError] = useState(message);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<"submit" | "resend" | null>(null);
  const inFlight = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.slice(1));
    const params = hash.has("error") || hash.has("error_code") ? hash : url.searchParams;
    if (!params.has("error") && !params.has("error_code")) return;
    setError(authErrorMessage({ code: params.get("error_code") ?? "otp_expired" }));
    if (params === hash) url.hash = "";
    else for (const key of ["error", "error_code", "error_description"]) url.searchParams.delete(key);
    window.history.replaceState(window.history.state, "", url);
  }, []);
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);

  function changeMode(next: AuthMode) {
    if (inFlight.current) return;
    form.current?.reset();
    setMode(next);
    setError("");
    setNotice("");
  }

  async function run(action: "submit" | "resend", event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (inFlight.current) return;
    setError("");
    setNotice("");
    if (!navigator.onLine) {
      setError("You are offline. Reconnect before signing in or creating an account.");
      return;
    }
    if (!supabase) {
      setError("Authentication is not configured. Contact the workspace owner.");
      return;
    }
    const values = new FormData(form.current!);
    inFlight.current = true;
    setPending(action);
    try {
      if (action === "resend") {
        await resendConfirmation(supabase, email);
        setNotice(confirmationNotice);
      } else {
        const result = await authenticate(supabase, mode, {
          email,
          password: String(values.get("password") ?? ""),
          confirmPassword: String(values.get("confirmPassword") ?? ""),
        });
        form.current?.reset();
        if (result === "confirmation") {
          setEmail(email.trim());
          setMode("signin");
          setNotice(confirmationNotice);
        }
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : authErrorMessage(error));
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  }

  return (
    <>
      <span className="eyebrow">Welcome home</span>
      <h2>{mode === "signin" ? "Good to have you back." : "Create your account"}</h2>
      <p className="muted">
        {mode === "signin" ? "Sign in to your private rental workspace." : "Create an account to access the shared rental workspace."}
      </p>
      <div className="button-row auth-modes" role="group" aria-label="Account options">
        <Button type="button" variant={mode === "signin" ? "primary" : "secondary"} aria-pressed={mode === "signin"} disabled={!!pending} onClick={() => changeMode("signin")}>Sign in</Button>
        <Button type="button" variant={mode === "signup" ? "primary" : "secondary"} aria-pressed={mode === "signup"} disabled={!!pending} onClick={() => changeMode("signup")}>Sign up</Button>
      </div>
      <form ref={form} className="form" aria-label={mode === "signin" ? "Sign in" : "Sign up"} onSubmit={(event) => void run("submit", event)} aria-busy={!!pending} noValidate>
        <fieldset disabled={!!pending}>
          <Field label="Email address">
            <input type="email" name="email" required autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
          </Field>
          <Field label="Password" hint={mode === "signup" ? "Use at least 8 characters. Choose a unique password." : undefined}>
            <input key={mode} type="password" name="password" required autoComplete={mode === "signup" ? "new-password" : "current-password"} />
          </Field>
          {mode === "signup" && <Field label="Confirm password">
            <input type="password" name="confirmPassword" required autoComplete="new-password" />
          </Field>}
        </fieldset>
        {error && <p className="error" role="alert" ref={alert} tabIndex={-1}>{error}</p>}
        {notice && (
          <div className="auth-notice" role="status">
            <strong>Check your email</strong>
            <p>{notice}</p>
          </div>
        )}
        <Button type="submit" disabled={!!pending} className="full">
          {pending === "submit" ? <><Loader2 className="spin" size={18} />{mode === "signup" ? "Creating account…" : "Signing in…"}</> : mode === "signup" ? "Create account" : "Sign in"}
        </Button>
        <Button type="button" variant="ghost" disabled={!!pending} onClick={() => void run("resend")}>
          {pending === "resend" ? "Sending confirmation…" : "Resend confirmation email"}
        </Button>
      </form>
      <p className="secure-note"><ShieldCheck size={16} />Sign in securely to manage your rental records.</p>
    </>
  );
}
