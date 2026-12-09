import { test, expect } from "playwright/test";

test("public demo checkout works without registration and simulates both outcomes on one account", async ({ page }, testInfo) => {
  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 320, height: 844 });
  let databaseRequests = 0;
  await page.route("https://bhara-test.supabase.co/**", async (route) => { databaseRequests++; await route.abort(); });
  await page.goto("/pay");
  await expect(page.getByRole("heading", { name: "Test payment checkout" })).toBeVisible();
  await expect(page.getByText("Sample bill · fictional tenant and flat")).toBeVisible();
  await expect(page.getByText("bhara_demo_owner", { exact: true })).toBeVisible();
  const qr = page.getByRole("img", { name: "QR code to open this test checkout on another device" });
  await expect(qr).toBeVisible();
  expect(await qr.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("demo-checkout.png"), fullPage: true });
  await page.getByRole("button", { name: "Simulate failed payment" }).click();
  await expect(page.getByRole("status")).toContainText("Test payment failed");
  await page.getByRole("button", { name: "Simulate successful payment" }).click();
  await expect(page.getByRole("heading", { name: "Test payment successful" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("₹11,145 simulated to Bhara Demo Owner");
  await expect(page.getByRole("status")).toContainText("Your actual bill and payment history remain unchanged");
  await expect(page.getByRole("status")).toContainText("DEMO-");
  await expect(page.getByRole("button", { name: "Simulate successful payment" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "Simulate successful payment" })).toBeVisible();
  expect(databaseRequests).toBe(0);
});

test("an invalid bill link never falls back to a sample payment", async ({ page }) => {
  await page.goto("/pay#invalid-bill-token");
  await expect(page.getByRole("region", { name: "Test payment checkout" }).getByRole("alert")).toContainText("invalid or expired");
  await expect(page.getByRole("button", { name: "Simulate successful payment" })).toHaveCount(0);
  await expect(page.getByRole("img")).toHaveCount(0);
});

test("Razorpay checkout retries verification of the same payment after a server error", async ({ page }) => {
  let orders = 0, verifications = 0;
  const sample = await (await page.request.post("/api/payments/demo", { data: { action: "view" } })).json();
  const order = { id: "order_browserTest", keyId: "rzp_test_browserTest", amount: 1114500, currency: "INR", proof: "a".repeat(64), expires: Date.now() + 1800000 };
  await page.route("https://checkout.razorpay.com/v1/checkout.js", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `window.Razorpay = class {
      constructor(options) { this.options = options; }
      on() {}
      open() { this.options.handler({ razorpay_order_id: this.options.order_id, razorpay_payment_id: "pay_browserTest", razorpay_signature: "b".repeat(64) }); }
    };`,
  }));
  await page.route("**/api/payments/demo", async (route) => {
    const input = route.request().postDataJSON();
    const checkout = { ...sample, gateway: "razorpay-test" };
    if (input.action === "order") { orders++; checkout.order = order; }
    if (input.action === "verify") {
      verifications++;
      expect(input.payment).toEqual({ orderId: order.id, paymentId: "pay_browserTest", signature: "b".repeat(64), proof: order.proof, expires: order.expires });
      if (verifications === 1) { await route.fulfill({ status: 502, json: { error: "Temporary verification failure" } }); return; }
      checkout.status = "verified"; checkout.receipt = "pay_browserTest";
    }
    await route.fulfill({ json: checkout });
  });
  await page.goto("/pay");
  await expect(page.getByRole("button", { name: "Pay with Razorpay Test" })).toBeEnabled();
  await page.getByRole("button", { name: "Pay with Razorpay Test" }).click();
  await expect(page.getByRole("region", { name: "Test payment checkout" }).getByRole("alert")).toContainText("Temporary verification failure");
  await expect(page.getByRole("heading", { name: "Test payment successful" })).toHaveCount(0);
  await page.getByRole("button", { name: "Check test payment status" }).click();
  await expect(page.getByRole("heading", { name: "Test payment successful" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("verified with Razorpay Test mode");
  await expect(page.getByRole("status")).toContainText("Your actual bill and payment history remain unchanged");
  expect(orders).toBe(1); expect(verifications).toBe(2);
});
