import { test, expect, type Page } from "playwright/test";
// Browser fixtures exist only behind intercepted test requests, never in Supabase.
async function signedIn(page: Page, role: "owner" | "admin" | null = "owner") {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const month = today.slice(0, 7) + "-01";
  const fixture: Record<string, unknown[]> = {
    apartments: [{ id: "a1", name: "Test property" }],
    units: [
      {
        id: "u1",
        apartment_id: "a1",
        flat_number: "T1",
        unit_type: "3BHK",
        allotted_rent: 10000,
        next_rent: null,
        next_rent_month: null,
        active: true,
      },
    ],
    tenants: [
      {
        id: "tenant1",
        full_name: "Test resident",
        phone: "9000000000",
        email: null,
      },
    ],
    tenancies: [
      {
        id: "t1",
        unit_id: "u1",
        tenant_id: "tenant1",
        start_date: month,
        end_date: null,
        rent_amount: 10000,
        deposit: 0,
        due_day: 5,
      },
    ],
    vacancies: [],
    rent_records: [
      {
        id: "r1",
        tenancy_id: "t1",
        unit_id: "u1",
        month,
        amount_due: 10000,
        due_date: today,
      },
    ],
    payments: [],
    settings: [],
    notification_log: [],
    audit_log: [],
  };
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  await page.route("https://bhara-test.supabase.co/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    let body: unknown = [];
    if (url.pathname === "/auth/v1/user") {
      body = {
        id: "00000000-0000-4000-8000-000000000001",
        email: "owner@example.test",
        user_metadata: { role: "owner" },
      };
    } else if (url.pathname.includes("/rpc/")) {
      const name = url.pathname.split("/").pop()!;
      const args = req.postDataJSON() ?? {};
      calls.push({ name, args });
      if (name === "save_payment")
        fixture.payments.push({
          id: "p1",
          rent_record_id: "r1",
          amount: args.p_amount,
          paid_on: args.p_date,
          mode: args.p_mode,
          reference: "",
          note: "",
          voided_at: null,
          void_reason: null,
        });
      if (name === "move_out") {
        (fixture.tenancies[0] as { end_date: string }).end_date = String(
          args.p_end,
        );
        fixture.vacancies = [
          {
            id: "v1",
            unit_id: "u1",
            start_date: args.p_end,
            end_date: null,
            rent_at_start: 10000,
          },
        ];
      }
      if (name === "move_in") {
        fixture.tenancies.push({
          id: "t2",
          unit_id: "u1",
          tenant_id: "tenant2",
          start_date: args.p_start,
          end_date: null,
        });
        fixture.tenants.push({
          id: "tenant2",
          full_name: args.p_name,
          phone: args.p_phone,
        });
        fixture.vacancies = [];
      }
      body =
        name === "current_app_role"
          ? role
          : name === "list_members"
            ? []
            : null;
    } else body = fixture[url.pathname.split("/").pop()!] ?? [];
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
  await page.addInitScript(() => {
    const token =
      btoa(JSON.stringify({ alg: "HS256", typ: "JWT" })) +
      "." +
      btoa(
        JSON.stringify({
          sub: "00000000-0000-4000-8000-000000000001",
          exp: Math.floor(Date.now() / 1000) + 3600,
          role: "authenticated",
        }),
      ) +
      ".test";
    localStorage.setItem(
      "sb-bhara-test-auth-token",
      JSON.stringify({
        access_token: token,
        refresh_token: "test-refresh",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        expires_in: 3600,
        token_type: "bearer",
        user: {
          id: "00000000-0000-4000-8000-000000000001",
          email: "owner@example.test",
          aud: "authenticated",
          role: "authenticated",
        },
      }),
    );
  });
  await page.goto("/");
  if (!role) {
    await expect(
      page.getByRole("heading", { name: "Workspace access required" }),
    ).toBeVisible();
    return { calls, fixture, today };
  }
  await expect(
    page.getByRole("heading", { name: "Your rentals, at a glance." }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /T1.*Pending/ })).toBeVisible();
  return { calls, fixture, today };
}
test("records a payment with prefilled balance and updates the tile", async ({
  page,
}) => {
  const { calls } = await signedIn(page);
  await page.getByRole("button", { name: /T1.*Pending/ }).click();
  await page.getByRole("button", { name: "Pay ₹10,000" }).click();
  await expect(page.getByLabel("Amount (₹)", { exact: true })).toHaveValue(
    "10000",
  );
  await page.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByRole("button", { name: /T1.*Paid/ })).toBeVisible();
  expect(calls.find((c) => c.name === "save_payment")?.args).toMatchObject({
    p_record: "r1",
    p_amount: 10000,
    p_mode: "upi",
  });
});
test("move-out starts vacancy and a new resident can move in", async ({
  page,
}) => {
  const { calls, today } = await signedIn(page);
  await page.getByRole("button", { name: /T1.*Pending/ }).click();
  await page.getByRole("button", { name: "Move out", exact: true }).click();
  await page.getByRole("button", { name: "Confirm move-out" }).click();
  await expect(page.getByRole("status")).toContainText("Saved");
  await page.getByRole("button", { name: /T1.*Pending/ }).click();
  await page.getByRole("button", { name: "Add tenant", exact: true }).click();
  await page.getByLabel("Tenant name").fill("New test resident");
  await page.getByLabel("Phone number").fill("9000000001");
  await page.getByRole("button", { name: "Add tenant", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Saved");
  expect(calls.find((c) => c.name === "move_out")?.args.p_end).toBe(today);
  expect(calls.find((c) => c.name === "move_in")?.args.p_name).toBe(
    "New test resident",
  );
});
test("supports keyboard dialog dismissal and fits narrow screens", async ({
  page,
}) => {
  await signedIn(page);
  await page.getByRole("button", { name: "Add unit", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("an unapproved account cannot open rental data despite forged owner metadata", async ({
  page,
}) => {
  const { calls } = await signedIn(page, null);
  await expect(
    page.getByRole("heading", { name: "Workspace access required" }),
  ).toBeVisible();
  await expect(page.getByText("Test resident", { exact: true })).toHaveCount(0);
  expect(calls.some((call) => call.name === "ensure_rents")).toBe(false);
});

test("admin can manage records but cannot manage owner settings or backups", async ({
  page,
}) => {
  await signedIn(page, "admin");
  await page
    .getByRole("button", { name: "Settings", exact: true })
    .filter({ visible: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Edit preferences", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Send test alert", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Enable notifications", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Download", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Manage account access", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Import CSV", exact: true }),
  ).toBeEnabled();
});
