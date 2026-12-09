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
  const [checkout, setCheckout] = useState<{ url: string; unitId: string; month: string } | null>(null);
  async function send(preview = false) {
    if (sending.current || (!preview && reason)) return;
    sending.current = true;
    setBusy(true); setMessage(""); setError(""); setCheckout(null);
    try {
      if (!supabase) throw new Error("Connect Supabase first.");
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session) throw new Error("Please sign in again before continuing.");
      const response = await fetch(`${process.env.NEXT_PUBLIC_WEB_URL ?? ""}${preview ? "/api/payments/demo" : "/api/alerts/tenant"}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ unitId, month, ...(preview ? { action: "create" } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || (preview ? "Could not create the test payment link." : "Could not send the email alert."));
      if (preview) { setCheckout({ url: result.url, unitId, month }); setMessage("Test link ready. No email was sent and no payment was recorded."); }
      else setMessage(result.warning || (result.alreadySent ? "This bill’s email was already submitted today." : "Email submitted with the latest bill breakdown."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send the email alert. Check the delivery log before retrying.");
    } finally {
      if (!preview) try { await onRefresh(); } catch { setError((current) => current || "Could not refresh the rent list. Reload to see the latest balance."); }
      sending.current = false; setBusy(false);
    }
  }
  return <div>
    <Button variant="secondary" type="button" disabled={busy || !!reason} onClick={() => void send()}>
      {busy ? "Please wait…" : "Send email alert"}
    </Button>
    <Button variant="ghost" type="button" disabled={busy} onClick={() => void send(true)}>Preview test payment</Button>
    {checkout?.unitId === unitId && checkout.month === month && <a className="button button-secondary" href={checkout.url} target="_blank" rel="noreferrer">Open test checkout</a>}
    {reason && <small>{reason}</small>}
    {message && <small role="status">{message}</small>}
    {error && <small className="text-red" role="alert">{error}</small>}
  </div>;
}
