import { test, expect, type Page } from "playwright/test";
// Browser fixtures exist only behind intercepted test requests, never in Supabase.
async function signedIn(page: Page) {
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
  function addUnit(apartment: string, room: string, type: string, rent: number, start: string) {
    let building = fixture.apartments.find((entry) => (entry as { name: string }).name === apartment) as { id: string; name: string } | undefined;
    if (!building) {
      building = { id: `a${fixture.apartments.length + 1}`, name: apartment };
      fixture.apartments.push(building);
    }
    const id = `u${fixture.units.length + 1}`;
    fixture.units.push({ id, apartment_id: building.id, flat_number: room, unit_type: type, allotted_rent: rent, next_rent: null, next_rent_month: null, active: true });
    fixture.vacancies.push({ id: `v${id}`, unit_id: id, start_date: start, end_date: null, rent_at_start: rent });
    return id;
  }
  await page.route("https://bhara-test.supabase.co/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    let body: unknown = [];
    if (url.pathname === "/auth/v1/user") {
      body = {
        id: "00000000-0000-4000-8000-000000000001",
        email: "owner@example.test",
        user_metadata: {},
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
      body = null;
      if (name === "create_unit") body = addUnit(args.p_apartment, args.p_flat, args.p_type, args.p_rent, args.p_start);
      if (name === "import_units") body = args.p_rows.map((row: { apartment_name: string; flat_number: string; room_type: string; allotted_rent: number; start_date: string }, index: number) => ({
        row: index + 1, ok: true, id: addUnit(row.apartment_name, row.flat_number, row.room_type, row.allotted_rent, row.start_date),
      }));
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
test("monthly rent moves a resident from Due to Paid immediately after recording payment", async ({ page }) => {
  await signedIn(page);
  await page.getByRole("button", { name: "Rent", exact: true }).filter({ visible: true }).click();
  const section = page.getByRole("region", { name: "Monthly rent", exact: true });
  await expect(section.getByRole("tab", { name: "Due 1", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(section.getByRole("tabpanel")).toContainText("Test resident");
  await section.getByRole("button", { name: "Record payment", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save payment", exact: true }).click();
  await expect(section.getByRole("tab", { name: "Due 0", exact: true })).toBeVisible();
  await expect(section.getByRole("tabpanel")).toContainText("All rent is settled");
  await section.getByRole("tab", { name: "Paid 1", exact: true }).click();
  await expect(section.getByRole("tabpanel")).toContainText("Test resident");
  await expect(section.getByRole("tabpanel")).toContainText("Test property · Room T1");
  await expect(section.getByRole("button", { name: "Record payment", exact: true })).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(section.getByRole("tab", { name: "Due 0", exact: true })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("monthly rent syncs remote payments on its timer and voids when the app regains focus", async ({ page }) => {
  await page.clock.install();
  const { calls, fixture, today } = await signedIn(page);
  await page.getByRole("button", { name: "Rent", exact: true }).filter({ visible: true }).click();
  const section = page.getByRole("region", { name: "Monthly rent", exact: true });
  await expect(section.getByRole("tab", { name: "Due 1", exact: true })).toBeVisible();
  fixture.payments.push({ id: "remote", rent_record_id: "r1", amount: 10000, paid_on: today, mode: "bank", reference: "", note: "", voided_at: null, void_reason: null });
  const checks = calls.filter((call) => call.name === "ensure_rents").length;
  await page.clock.fastForward(30_001);
  await expect.poll(() => calls.filter((call) => call.name === "ensure_rents").length).toBeGreaterThan(checks);
  await expect(section.getByRole("tab", { name: "Paid 1", exact: true })).toBeVisible();
  (fixture.payments[0] as { voided_at: string | null }).voided_at = today;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(section.getByRole("tab", { name: "Due 1", exact: true })).toBeVisible();
  await expect(section.getByRole("tabpanel")).toContainText("Test resident");
});

test("monthly rent filters months and apartments and preserves records during a failed sync", async ({ page }) => {
  const { fixture, today } = await signedIn(page);
  await page.getByRole("button", { name: "Rent", exact: true }).filter({ visible: true }).click();
  const section = page.getByRole("region", { name: "Monthly rent", exact: true });
  const previous = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
  previous.setUTCMonth(previous.getUTCMonth() - 1);
  const month = previous.toISOString().slice(0, 10);
  fixture.rent_records.push({ id: "old-rent", tenancy_id: "t1", unit_id: "u1", month, amount_due: 9000, due_date: month.slice(0, 7) + "-05" });
  fixture.apartments.push({ id: "empty", name: "Empty property" });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("option", { name: "Empty property" })).toBeAttached();
  await page.getByLabel("Selected month", { exact: true }).fill(month.slice(0, 7));
  await expect(section.getByRole("tabpanel")).toContainText("₹9,000");
  await page.getByLabel("Filter by apartment", { exact: true }).selectOption("empty");
  await expect(section.getByRole("tabpanel")).toContainText("No rent records for this month");
  await page.getByLabel("Filter by apartment", { exact: true }).selectOption("");
  await page.route("**/rest/v1/units?*", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Temporary test outage" }) }));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("alert")).toContainText("Could not sync records");
  await expect(section.getByRole("tabpanel")).toContainText("Test resident");
  await expect(section.getByRole("tabpanel")).toContainText("₹9,000");
  await page.unroute("**/rest/v1/units?*");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByRole("alert")).toHaveCount(0);
});
test("manual unit entry validates duplicates and persists apartment, room and BHK type", async ({ page }) => {
  const { calls, today } = await signedIn(page);
  await page.getByRole("button", { name: "Add unit", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Apartment name", { exact: true }).fill("Test property");
  await dialog.getByLabel("Room / flat number", { exact: true }).fill("T1");
  await dialog.getByLabel("Unit type", { exact: true }).fill("2 bhk");
  await dialog.getByLabel("Monthly rent (₹)", { exact: true }).fill("12000");
  await dialog.getByRole("button", { name: "Add unit", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("already has that room");
  expect(calls.some((call) => call.name === "create_unit")).toBe(false);
  await dialog.getByLabel("Room / flat number", { exact: true }).fill("002");
  await dialog.getByRole("button", { name: "Add unit", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(calls.find((call) => call.name === "create_unit")?.args).toEqual({ p_apartment: "Test property", p_flat: "002", p_type: "2BHK", p_rent: 12000, p_start: today });
  await expect(page.getByRole("button", { name: /002.*Vacant/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /002.*Vacant/ })).toBeVisible();
});

test("standard CSV previews unit types, skips invalid rows and imports valid units", async ({ page }) => {
  const { calls, today } = await signedIn(page);
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download blank template" }).click();
  expect((await download).suggestedFilename()).toBe("rent_units.csv");
  const header = "apartment_name,room_number,unit_type,monthly_rent,start_date,resident_name,phone,email\n";
  await dialog.locator('input[type="file"]').setInputFiles({ name: "units.csv", mimeType: "text/csv", buffer: Buffer.from(header + [
    `Test property,T1,3BHK,10000,${today},,,`,
    `New property,201,1 bhk,8000,${today},,,`,
    `New property,202,2bhk,12000,${today},,,`,
    `New property,203,,18000,${today},,,`,
  ].join("\n")) });
  await expect(dialog.getByText("New property · 201 · 1BHK", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Duplicate apartment and flat number", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Import 2 valid rows", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("2 units imported");
  const rows = calls.find((call) => call.name === "import_units")?.args.p_rows;
  expect(rows).toMatchObject([{ apartment_name: "New property", flat_number: "201", room_type: "1BHK", allotted_rent: 8000 }, { flat_number: "202", room_type: "2BHK" }]);
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("button", { name: /201.*Vacant/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /202.*Vacant/ })).toBeVisible();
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

test("a signed-in account can manage all settings and backups without roles", async ({
  page,
}) => {
  await signedIn(page);
  await page
    .getByRole("button", { name: "Settings", exact: true })
    .filter({ visible: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Edit preferences", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Send test alert", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Enable notifications", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Download", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Manage account access", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Import CSV", exact: true }),
  ).toBeEnabled();
});
