"use client";
import { useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Button } from "./ui/button";

export function TenantEmailAlert({ unitId, month, reason, onRefresh }: {
  unitId: string; month: string; reason?: string; onRefresh: () => Promise<void>;
}) {
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function send() {
    if (sending.current || reason) return;
    sending.current = true;
    setBusy(true); setMessage(""); setError("");
    try {
      if (!supabase) throw new Error("Connect Supabase first.");
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session) throw new Error("Please sign in again before sending an email alert.");
      const response = await fetch(`${process.env.NEXT_PUBLIC_WEB_URL ?? ""}/api/alerts/tenant`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ unitId, month }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not send the email alert.");
      setMessage(result.warning || (result.alreadySent ? "This bill’s email was already submitted today." : "Email submitted with the latest bill breakdown."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send the email alert. Check the delivery log before retrying.");
    } finally {
      try { await onRefresh(); } catch { setError((current) => current || "Could not refresh the rent list. Reload to see the latest balance."); }
      sending.current = false; setBusy(false);
    }
  }
  return <div>
    <Button variant="secondary" type="button" disabled={busy || !!reason} onClick={send}>
      {busy ? "Sending email…" : "Send email alert"}
    </Button>
    {reason && <small>{reason}</small>}
    {message && <small role="status">{message}</small>}
    {error && <small className="text-red" role="alert">{error}</small>}
  </div>;
}
