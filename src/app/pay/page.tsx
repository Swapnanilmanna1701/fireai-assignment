"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { monthLabel, rupees, shiftMonth } from "@/lib/rules";
import type { DemoCheckout } from "@/lib/demo-payment-links";

async function requestCheckout(token: string, action: "view" | "success" | "failure", expectedDue?: number, signal?: AbortSignal): Promise<DemoCheckout> {
  const response = await fetch("/api/payments/demo", {
    method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", signal,
    body: JSON.stringify({ action, ...(token ? { token } : {}), ...(expectedDue === undefined ? {} : { expectedDue }) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not load the test checkout.");
  return result;
}
export default function PaymentPage() {
  const [checkout, setCheckout] = useState<DemoCheckout | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const token = useRef("");
  const submitting = useRef(false);
  useEffect(() => {
    token.current = window.location.hash.slice(1);
    const controller = new AbortController();
    void requestCheckout(token.current, "view", undefined, controller.signal).then(setCheckout).catch((cause) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load the test checkout.");
    });
    const reload = () => window.location.reload();
    window.addEventListener("hashchange", reload);
    return () => { controller.abort(); window.removeEventListener("hashchange", reload); };
  }, []);
  async function simulate(action: "success" | "failure") {
    if (!checkout || submitting.current || checkout.status === "simulated") return;
    submitting.current = true; setBusy(true); setError("");
    try { setCheckout(await requestCheckout(token.current, action, Math.round(checkout.bill.due * 100))); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Test payment could not be simulated."); setCheckout(null); }
    finally { submitting.current = false; setBusy(false); }
  }
  return <main className="demo-checkout">
    <a className="demo-brand" href="/">Bhara</a>
    <div className="demo-notice"><strong>Developer test mode</strong><p>No money moves. No bank, card, or UPI details are needed.</p></div>
    <section className="panel demo-payment-panel" aria-labelledby="payment-title" aria-busy={busy}>
      <header><h1 id="payment-title">Test payment checkout</h1><p className="muted">No Bhara account or sign-in required.</p></header>
      {error && <div role="alert"><p className="text-red">{error}</p><Button variant="secondary" onClick={() => window.location.reload()}>Reload bill</Button></div>}
      {!checkout && !error && <p role="status">Loading bill…</p>}
      {checkout && <>
        {checkout.sample && <p className="demo-sample">Sample bill · fictional tenant and flat</p>}
        <div><h2>{checkout.bill.apartment} · Flat {checkout.bill.flat}</h2><p className="muted">Rent for {monthLabel(checkout.bill.month)}</p></div>
        <div className="demo-amount"><span>Outstanding bill</span><strong>{rupees(checkout.bill.due)}</strong></div>
        <dl className="demo-breakdown">
          <div><dt>Rent</dt><dd>{rupees(checkout.bill.baseRent)}</dd></div>
          <div><dt>Electricity</dt><dd>{rupees(checkout.bill.electricity)}</dd></div>
          <div><dt>Water</dt><dd>{rupees(checkout.bill.water)}</dd></div>
          <div><dt>Total bill</dt><dd>{rupees(checkout.bill.total)}</dd></div>
          <div><dt>Already received</dt><dd>{rupees(checkout.bill.paid)}</dd></div>
        </dl>
        <small className="muted">Electricity and water are for {monthLabel(shiftMonth(checkout.bill.month, -1))}.</small>
        <div className="demo-recipient"><span>Single demo recipient</span><strong>{checkout.account.name}</strong><small>{checkout.account.id}</small></div>
        {checkout.status === "simulated" ? <div className="demo-result" role="status">
          <h2>Test payment successful</h2><p>{rupees(checkout.bill.due)} simulated to {checkout.account.name}.</p><small>Test receipt: {checkout.receipt}</small>
          <p>No money was transferred. Your actual bill and payment history remain unchanged.</p>
        </div> : <>
          <figure className="demo-qr"><img src={checkout.qr} width={320} height={320} alt="QR code to open this test checkout on another device" />
            <figcaption>Scan with your phone camera to open this same test bill. This is a demo checkout QR, not a UPI payment QR.</figcaption>
          </figure>
          <p>Already on your phone? Use the test buttons below.</p>
          {checkout.status === "failed" && <p className="text-red" role="status">Test payment failed. No money moved. You can try again.</p>}
          <div className="demo-actions">
            <Button disabled={busy} onClick={() => void simulate("success")}>{busy ? "Processing test…" : "Simulate successful payment"}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => void simulate("failure")}>Simulate failed payment</Button>
          </div>
        </>}
      </>}
    </section>
    <p className="muted demo-footer">Developer preview only. Contact the owner to arrange real payment. Test results reset when you reload.</p>
  </main>;
}
