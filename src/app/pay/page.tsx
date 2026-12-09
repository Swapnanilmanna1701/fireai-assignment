"use client";
import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { Button } from "@/components/ui/button";
import { monthLabel, rupees, shiftMonth } from "@/lib/rules";
import type { DemoCheckout } from "@/lib/demo-payment-links";
import type { RazorpayVerification } from "@/lib/razorpay-test";

type RazorpayResult = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
declare global {
  interface Window {
    Razorpay?: new (options: {
      key: string; order_id: string; amount: number; currency: string; name: string; description: string;
      handler: (result: RazorpayResult) => void;
      modal: { ondismiss: () => void };
    }) => { open: () => void; on: (event: "payment.failed", handler: () => void) => void };
  }
}
async function requestCheckout(token: string, action: "view" | "success" | "failure" | "order" | "verify", options: { expectedDue?: number; signal?: AbortSignal; payment?: RazorpayVerification } = {}): Promise<DemoCheckout> {
  const response = await fetch("/api/payments/demo", {
    method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", signal: options.signal,
    body: JSON.stringify({ action, ...(token ? { token } : {}), expectedDue: options.expectedDue, payment: options.payment }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not load the test checkout.");
  return result;
}
export default function PaymentPage() {
  const [checkout, setCheckout] = useState<DemoCheckout | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [razorpayReady, setRazorpayReady] = useState(false);
  const [verification, setVerification] = useState<RazorpayVerification | null>(null);
  const token = useRef("");
  const submitting = useRef(false);
  const autoOpened = useRef(false);
  useEffect(() => {
    token.current = window.location.hash.slice(1);
    const controller = new AbortController();
    void requestCheckout(token.current, "view", { signal: controller.signal }).then(setCheckout).catch((cause) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load the test checkout.");
    });
    const reload = () => window.location.reload();
    window.addEventListener("hashchange", reload);
    return () => { controller.abort(); window.removeEventListener("hashchange", reload); };
  }, []);
  async function simulate(action: "success" | "failure") {
    if (!checkout || submitting.current || checkout.status === "simulated") return;
    submitting.current = true; setBusy(true); setError("");
    try { setCheckout(await requestCheckout(token.current, action, { expectedDue: Math.round(checkout.bill.due * 100) })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Test payment could not be simulated."); setCheckout(null); }
    finally { submitting.current = false; setBusy(false); }
  }
  async function verifyPayment(payment: RazorpayVerification, amount: number) {
    submitting.current = true; setBusy(true); setError("");
    try { setCheckout(await requestCheckout(token.current, "verify", { expectedDue: amount, payment })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not verify the test payment. Check its status again."); }
    finally { submitting.current = false; setBusy(false); }
  }
  async function payWithRazorpay() {
    if (!checkout || submitting.current) return;
    const amount = Math.round(checkout.bill.due * 100);
    if (verification) { await verifyPayment(verification, amount); return; }
    const Razorpay = window.Razorpay;
    if (!Razorpay) { setError("Razorpay checkout did not load. Reload the page and try again."); return; }
    submitting.current = true; setBusy(true); setError("");
    try {
      const result = await requestCheckout(token.current, "order", { expectedDue: amount });
      const order = result.order;
      if (!order) throw new Error("Razorpay did not return a test order.");
      let handled = false;
      const popup = new Razorpay({
        key: order.keyId, order_id: order.id, amount: order.amount, currency: order.currency,
        name: "Bhara", description: "Test payment only - no real rent collection",
        handler: (response) => {
          handled = true;
          if (response.razorpay_order_id !== order.id) {
            setError("Razorpay returned a different order. Check the Test dashboard.");
            submitting.current = false; setBusy(false); return;
          }
          const payment = { orderId: order.id, paymentId: response.razorpay_payment_id, signature: response.razorpay_signature, proof: order.proof, expires: order.expires };
          setVerification(payment);
          void verifyPayment(payment, order.amount);
        },
        modal: { ondismiss: () => { if (!handled) { submitting.current = false; setBusy(false); } } },
      });
      popup.on("payment.failed", () => setError("Razorpay test payment failed. Retry in checkout or close it to return."));
      popup.open();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open Razorpay Test checkout.");
      submitting.current = false; setBusy(false);
    }
  }
  const razorpay = checkout?.gateway === "razorpay-test";
  useEffect(() => {
    if (!razorpay || !razorpayReady || checkout?.status !== "ready" || autoOpened.current ||
      new URLSearchParams(window.location.search).get("checkout") !== "razorpay") return;
    autoOpened.current = true;
    void payWithRazorpay();
  });
  return <main className="demo-checkout">
    {razorpay && <Script src="https://checkout.razorpay.com/v1/checkout.js" onReady={() => setRazorpayReady(true)} onError={() => setError("Razorpay checkout could not load. Reload the page to retry.")} />}
    <a className="demo-brand" href="/">Bhara</a>
    <div className="demo-notice"><strong>{razorpay ? "Razorpay Test mode" : "Developer test mode"}</strong><p>{razorpay ? "No real money moves. Use only Razorpay test payment details." : "No money moves. No bank, card, or UPI details are needed."}</p></div>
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
        <div className="demo-recipient">{razorpay ? <><span>Payment gateway</span><strong>Razorpay · Test mode</strong></> : <><span>Single demo recipient</span><strong>{checkout.account.name}</strong><small>{checkout.account.id}</small></>}</div>
        {checkout.status === "simulated" || checkout.status === "verified" ? <div className="demo-result" role="status">
          <h2>Test payment successful</h2><p>{rupees(checkout.bill.due)} {checkout.status === "verified" ? "verified with Razorpay Test mode" : `simulated to ${checkout.account.name}`}.</p><small>Test receipt: {checkout.receipt}</small>
          <p>No money was transferred. Your actual bill and payment history remain unchanged.</p>
        </div> : <>
          <figure className="demo-qr"><img src={checkout.qr} width={320} height={320} alt={razorpay ? "QR code to open Razorpay Test checkout" : "QR code to open this test checkout on another device"} />
            <figcaption>{razorpay ? "Scan with your phone camera to open Razorpay Test checkout directly for this bill. No real money moves." : "Scan with your phone camera to open this same test bill. This is a demo checkout QR, not a UPI payment QR."}</figcaption>
          </figure>
          <p>Already on your phone? Use the test {razorpay ? "checkout" : "buttons"} below.</p>
          {checkout.status === "authorized" && <p role="status">Test payment authorized; capture is still pending. Check its status again without making another payment.</p>}
          {checkout.status === "failed" && <p className="text-red" role="status">Test payment failed. No money moved. You can try again.</p>}
          <div className="demo-actions">
            {razorpay ? <Button disabled={busy || (!razorpayReady && !verification)} onClick={() => void payWithRazorpay()}>
              {busy ? "Processing test…" : verification ? "Check test payment status" : !razorpayReady ? "Loading Razorpay…" : "Pay with Razorpay Test"}
            </Button> : <>
            <Button disabled={busy} onClick={() => void simulate("success")}>{busy ? "Processing test…" : "Simulate successful payment"}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => void simulate("failure")}>Simulate failed payment</Button>
            </>}
          </div>
        </>}
      </>}
    </section>
    <p className="muted demo-footer">Developer preview only. Contact the owner to arrange real payment. Test results reset when you reload.</p>
  </main>;
}
