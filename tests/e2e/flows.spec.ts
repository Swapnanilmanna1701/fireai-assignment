import { test, expect, type Page } from "playwright/test";
import type { UtilityBill } from "../../src/lib/types";
import { shiftMonth } from "../../src/lib/rules";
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
    utility_bills: [
      { id: "zero-electric", unit_id: "u1", kind: "electricity", month: shiftMonth(month, -1), consumed_units: 0, unit_rate: 7.25, amount: 0, paid_on: null, payment_mode: null, payment_note: "", version: 1 },
      { id: "zero-water", unit_id: "u1", kind: "water", month: shiftMonth(month, -1), consumed_units: null, unit_rate: null, amount: 0, paid_on: null, payment_mode: null, payment_note: "", version: 1 },
    ],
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
      if (name === "save_tenant_reminder_contact") {
        const tenant = fixture.tenants.find((entry) => (entry as { id: string }).id === args.p_tenant);
        Object.assign(tenant!, { phone: args.p_phone, email: args.p_email, reminder_email: args.p_email_enabled, reminder_whatsapp: args.p_whatsapp_enabled });
      }
      if (name === "save_tenant_reminder_settings") {
        fixture.settings = [{ ...(fixture.settings[0] as object ?? {}), id: 1, tenant_reminders_enabled: args.p_enabled, tenant_reminders_repeat: args.p_repeat }];
      }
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
        const tenancy = fixture.tenancies.find((item) => (item as { unit_id: string; end_date: string | null }).unit_id === args.p_unit && !(item as { end_date: string | null }).end_date) as { end_date: string | null };
        tenancy.end_date = String(args.p_end);
        fixture.vacancies.push({
            id: `v${fixture.vacancies.length + 1}`,
            unit_id: args.p_unit,
            start_date: args.p_end,
            end_date: null,
            rent_at_start: 10000,
          });
      }
      if (name === "move_in") {
        const tenantId = `tenant${fixture.tenants.length + 1}`;
        const tenancyId = `t${fixture.tenancies.length + 1}`;
        fixture.tenancies.push({
          id: tenancyId,
          unit_id: args.p_unit,
          tenant_id: tenantId,
          start_date: args.p_start,
          end_date: null,
        });
        fixture.tenants.push({
          id: tenantId,
          full_name: args.p_name,
          phone: args.p_phone,
        });
        for (const item of fixture.vacancies) {
          const vacancy = item as { unit_id: string; end_date: string | null };
          if (vacancy.unit_id === args.p_unit && !vacancy.end_date) vacancy.end_date = args.p_start;
        }
        fixture.rent_records.push({ id: `r${fixture.rent_records.length + 1}`, unit_id: args.p_unit, tenancy_id: tenancyId, month: String(args.p_start).slice(0, 7) + "-01", amount_due: args.p_rent, due_date: today });
      }
      body = null;
      if (name === "create_apartment") {
        body = `a${fixture.apartments.length + 1}`;
        fixture.apartments.push({ id: body, name: args.p_name });
      }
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
  await expect(page.getByRole("button", { name: /^T1 (Pending|Overdue)/ })).toBeVisible();
  return { calls, fixture, today };
}
for (const width of [320, 390, 768, 1280]) {
  test(`responsive screens and forms fit at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    const { fixture } = await signedIn(page);
    Object.assign(fixture.apartments[0]!, { name: "GardenResidencesWithAnExtraLongApartmentName" });
    Object.assign(fixture.tenants[0]!, { full_name: "ResidentWithAnExtraLongNameForSmallScreens", email: "resident.with.a.long.email.address@example.test" });
    await page.reload();
    async function fits(label: string) {
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), { message: `${label}: page must not scroll sideways` }).toBeLessThanOrEqual(1);
    }
    async function dialogFits() {
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth), "Dialog content must fit its width").toBeLessThanOrEqual(1);
      if (width === 390) await dialog.screenshot({ path: testInfo.outputPath("dialog.png") });
      await dialog.locator(".button").last().scrollIntoViewIfNeeded();
      await expect(dialog.locator(".button").last()).toBeInViewport();
      await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
    }
    for (const tab of ["Home", "Units", "Tenants", "Rent", "Utilities", "History", "Settings"]) {
      await page.getByRole("navigation").filter({ visible: true }).getByRole("button", { name: new RegExp(`^${tab}(?:\\s|$)`) }).click();
      await fits(tab);
      if (width <= 768) {
        for (const button of await page.getByRole("navigation", { name: "Mobile navigation" }).getByRole("button").all()) {
          await expect(button).toBeInViewport({ ratio: 1 });
        }
      }
      if (width === 390) await page.screenshot({ path: testInfo.outputPath(`${tab}.png`), fullPage: true });
      if (tab === "Units") {
        const flats = page.getByRole("region", { name: "Flats and current occupancy", exact: true });
        if (width <= 768) {
          expect(await flats.evaluate((element) => element.scrollWidth - element.clientWidth), "Flat details and actions must fit without horizontal scrolling").toBeLessThanOrEqual(1);
          for (const button of await flats.getByRole("button").all()) {
            await button.scrollIntoViewIfNeeded();
            await expect(button).toBeInViewport({ ratio: 1 });
            expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
          }
          if (width === 390) await flats.screenshot({ path: testInfo.outputPath("unit-card.png") });
        } else {
          await expect(flats.getByRole("columnheader", { name: "Monthly rent" })).toBeVisible();
        }
        await flats.getByRole("button", { name: "View details", exact: true }).click();
        await dialogFits();
        await page.getByRole("combobox", { name: "Occupancy", exact: true }).selectOption("Vacant");
        await expect(page.getByText("No flats match your filters", { exact: true })).toBeVisible();
        await page.getByRole("combobox", { name: "Occupancy", exact: true }).selectOption("All");
        await page.getByLabel("Search units", { exact: true }).fill("T1");
        await expect(flats.getByRole("rowheader", { name: "T1", exact: true })).toBeVisible();
        await page.getByRole("button", { name: "Add unit", exact: true }).click();
        await dialogFits();
      }
      if (tab === "Tenants") {
        const table = page.getByRole("region", { name: /Tenants table/ });
        await expect(table.getByText("resident.with.a.long.email.address@example.test")).toBeVisible();
        await table.getByRole("button", { name: "Edit email / phone", exact: true }).click();
        await dialogFits();
        await page.getByRole("button", { name: "Import tenants CSV", exact: true }).click();
        await dialogFits();
      }
      if (tab === "Rent") {
        await page.getByRole("button", { name: "Record rent payment", exact: true }).click();
        await dialogFits();
      }
      if (tab === "Utilities") {
        await page.getByRole("button", { name: "Import electricity CSV", exact: true }).click();
        await dialogFits();
        await page.getByRole("tab", { name: "Water", exact: true }).click();
        await page.getByRole("button", { name: "Import water CSV", exact: true }).click();
        await dialogFits();
      }
    }
  });
}

test("move-in date edits retain input on failure and refresh tenant and unit details", async ({ page }) => {
  const { fixture, today } = await signedIn(page);
  const original = today.slice(0, 7) + "-01";
  const earlier = new Date(`${original}T12:00:00Z`);
  earlier.setUTCMonth(earlier.getUTCMonth() - 1);
  earlier.setUTCDate(10);
  const corrected = earlier.toISOString().slice(0, 10);
  let attempts = 0;
  await page.route("**/rest/v1/rpc/edit_move_in_date", async (route) => {
    const args = route.request().postDataJSON();
    expect(args).toEqual({ p_tenancy: "t1", p_start: corrected, p_expected_start: original });
    if (++attempts === 1) {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Temporary save failure" }) });
      return;
    }
    (fixture.tenancies[0] as { start_date: string }).start_date = corrected;
    fixture.rent_records.push({ id: "earlier-rent", tenancy_id: "t1", unit_id: "u1", month: corrected.slice(0, 7) + "-01", amount_due: 10000, due_date: corrected.slice(0, 7) + "-05" });
    await route.fulfill({ contentType: "application/json", body: "null" });
  });
  await page.getByRole("button", { name: "Tenants", exact: true }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Edit move-in date", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("New move-in date", { exact: true }).fill(corrected);
  await expect(dialog.getByRole("status")).toContainText("1 earlier rent months");
  await dialog.getByRole("button", { name: "Save move-in date", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Temporary save failure");
  await expect(dialog.getByLabel("New move-in date", { exact: true })).toHaveValue(corrected);
  await dialog.getByRole("button", { name: "Save move-in date", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("row", { name: /Test resident/ })).toContainText(corrected);
  await page.getByRole("button", { name: /^Units/ }).filter({ visible: true }).click();
  await expect(page.getByRole("row", { name: /T1/ })).toContainText(`Joined ${corrected}`);
  await page.getByRole("button", { name: "View details", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Edit move-in date", exact: true })).toBeVisible();
});
test("tenant contacts and reminder settings save without sending test messages", async ({ page }) => {
  const { calls, fixture } = await signedIn(page);
  await page.getByRole("button", { name: "Tenants", exact: true }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Edit email / phone" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Phone / WhatsApp number").fill("+919876543210");
  await dialog.getByLabel("Tenant email").fill("resident@example.test");
  await dialog.getByLabel("Send rent reminders by email").check();
  await dialog.getByLabel("Tenant has agreed to receive rent reminders on WhatsApp").check();
  await dialog.getByRole("button", { name: "Save contact details" }).click();
  await expect(dialog).not.toBeVisible();
  expect(fixture.tenants[0]).toMatchObject({ email: "resident@example.test", reminder_email: true, reminder_whatsapp: true });
  await page.getByRole("button", { name: "Edit email / phone", exact: true }).click();
  await expect(dialog.getByLabel("Tenant email")).toHaveValue("resident@example.test");
  await dialog.getByLabel("Tenant email").fill("updated@example.test");
  await dialog.getByRole("button", { name: "Save contact details" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("row", { name: /Test resident/ })).toContainText("updated@example.test");
  expect(fixture.tenants[0]).toMatchObject({ email: "updated@example.test", phone: "+919876543210", reminder_email: true, reminder_whatsapp: true });
  await page.getByRole("button", { name: "Edit email / phone", exact: true }).click();
  await expect(dialog.getByLabel("Tenant email")).toHaveValue("updated@example.test");
  await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).filter({ visible: true }).click();
  const settings = page.getByRole("region", { name: "Tenant bill reminders" });
  await expect(settings.locator(".record-row, .reminder-issues")).toHaveCount(0);
  await expect(settings.getByRole("button", { name: "Edit recipient" })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Edit tenant contact" })).toHaveCount(0);
  await settings.getByLabel("Enable automatic tenant reminders").check();
  await settings.getByRole("button", { name: "Save tenant reminder settings" }).click();
  await expect.poll(() => calls.some((call) => call.name === "save_tenant_reminder_settings" && call.args.p_enabled === true)).toBe(true);
  expect(calls.some((call) => call.name === "claim_notification")).toBe(false);
});
test("tenants sync with occupancy and support legacy import and six-column export", async ({ page }) => {
  const { fixture, today } = await signedIn(page);
  await page.getByRole("button", { name: "Tenants", exact: true }).filter({ visible: true }).click();
  const tenants = page.getByRole("region", { name: "Tenants", exact: true });
  await expect(tenants.getByRole("row", { name: /Test resident/ })).toContainText("Test property");
  await page.getByRole("button", { name: /^Units/ }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Mark vacant", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm move-out" }).click();
  await page.getByRole("button", { name: "Tenants", exact: true }).filter({ visible: true }).click();
  await expect(tenants.getByText("No tenants to show")).toBeVisible();
  await tenants.getByRole("button", { name: "Import tenants CSV" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator('input[type="file"]').setInputFiles({ name: "tenants.csv", mimeType: "text/csv", buffer: Buffer.from('Name,Apartment Name,Flat number,Rent,Flat Type\n"CSV, Resident",Test property,T1,12000,3BHK') });
  await expect(dialog.getByText("1 ready · 0 need attention")).toBeVisible();
  let attempts = 0;
  await page.route("**/rest/v1/rpc/import_tenants", async (route) => {
    const args = route.request().postDataJSON();
    expect(args.p_rows[0]).toMatchObject({ resident_name: "CSV, Resident", flat_number: "T1", allotted_rent: 12000, start_date: today });
    if (++attempts === 1) {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Temporary import failure" }) });
      return;
    }
    fixture.tenants.push({ id: "csv-resident", full_name: "CSV, Resident", phone: "", email: null });
    fixture.tenancies.push({ id: "csv-tenancy", unit_id: "u1", tenant_id: "csv-resident", start_date: today, end_date: null, rent_amount: 12000, deposit: 0, due_day: 5 });
    (fixture.units[0] as { allotted_rent: number }).allotted_rent = 12000;
    (fixture.vacancies[0] as { end_date: string | null }).end_date = today;
    await route.fulfill({ contentType: "application/json", body: JSON.stringify([{ row: 1, ok: true }]) });
  });
  await dialog.getByRole("button", { name: "Import 1 valid tenants" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Temporary import failure");
  await dialog.getByRole("button", { name: "Import 1 valid tenants" }).click();
  await expect(dialog.getByRole("status")).toContainText("1 tenants imported");
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(tenants.getByRole("row", { name: /CSV, Resident/ })).toContainText("₹12,000");
  const pendingDownload = page.waitForEvent("download");
  await tenants.getByRole("button", { name: "Export tenants CSV" }).click();
  const file = await pendingDownload;
  expect(file.suggestedFilename()).toBe("tenants.csv");
  const chunks = [];
  for await (const chunk of (await file.createReadStream())!) chunks.push(Buffer.from(chunk));
  const csv = Buffer.concat(chunks).toString("utf8");
  expect(csv).toContain('"Name","Apartment Name","Flat number","Phone number (+91)","Date of Join","Email(Optional)"');
  expect(csv).toContain(`"CSV, Resident","Test property","T1","","${today}",""`);
  expect(csv).not.toContain("Test resident");
  await page.getByRole("button", { name: /^Units/ }).filter({ visible: true }).click();
  await expect(page.getByRole("row", { name: /T1/ })).toContainText("CSV, Resident");
});
test("Numbers tenant sheet marks a flat occupied and syncs contact updates back to Units", async ({ page }) => {
  const { fixture, today } = await signedIn(page);
  await page.getByRole("button", { name: /^Units/ }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Mark vacant", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm move-out" }).click();
  await expect(page.getByRole("row", { name: /T1/ })).toContainText("Vacant");
  let imports = 0;
  await page.route("**/rest/v1/rpc/sync_tenants", async (route) => {
    const row = route.request().postDataJSON().p_rows[0];
    expect(row).toMatchObject({ unit_id: "u1", resident_name: "Sheet Resident", start_date: today,
      phone: "+919876543210", email: imports ? "updated@example.test" : "first@example.test", expected_tenancy_id: imports ? "sheet-tenancy" : null });
    if (!imports++) {
      fixture.tenants.push({ id: "sheet-resident", full_name: row.resident_name, phone: row.phone, email: row.email });
      fixture.tenancies.push({ id: "sheet-tenancy", unit_id: "u1", tenant_id: "sheet-resident", start_date: row.start_date, end_date: null });
      (fixture.vacancies[0] as { end_date: string | null }).end_date = today;
    } else Object.assign(fixture.tenants.find((tenant) => (tenant as { id: string }).id === "sheet-resident") as object, { email: row.email });
    await route.fulfill({ contentType: "application/json", body: JSON.stringify([{ row: 1, ok: true }]) });
  });
  for (const email of ["first@example.test", "updated@example.test"]) {
    await page.getByRole("button", { name: "Tenants", exact: true }).filter({ visible: true }).click();
    await page.getByRole("button", { name: "Import tenants CSV", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator('input[type="file"]').setInputFiles({ name: "Tenets.csv", mimeType: "text/csv",
      buffer: Buffer.from(`Tenets\nName,Apartment Name,Flat number,Phone number (+91),Date of Join,Email(Optional)\nSheet Resident,Test property,T1,9876543210,,${email}`) });
    await expect(dialog.getByText("1 ready · 0 need attention")).toBeVisible();
    await dialog.getByRole("button", { name: "Import 1 valid tenants" }).click();
    await expect(dialog.getByRole("status")).toContainText("1 tenants imported");
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await page.getByRole("button", { name: /^Units/ }).filter({ visible: true }).click();
    const flat = page.getByRole("row", { name: /T1/ });
    await expect(flat).toContainText("Occupied");
    await expect(flat).toContainText("Sheet Resident");
    await expect(flat).toContainText("+919876543210");
    await expect(flat).toContainText(email);
    await expect(flat).toContainText(`Joined ${today}`);
  }
  expect(imports).toBe(2);
});
test("monthly electricity and water CSV imports and manual bills sync totals and track collection separately", async ({ page }) => {
  const { today } = await signedIn(page);
  const consumption = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
  consumption.setUTCMonth(consumption.getUTCMonth() - 1);
  const month = consumption.toISOString().slice(0, 7);
  const bills: UtilityBill[] = [];
  await page.route("**/rest/v1/utility_bills?*", async (route) => {
    const selected = new URL(route.request().url()).searchParams.get("month")?.replace("eq.", "");
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(bills.filter((bill) => !selected || bill.month === selected)) });
  });
  await page.route("**/rest/v1/rpc/save_utility_bill", async (route) => {
    const args = route.request().postDataJSON();
    expect(args.p_unit).toBe("u1");
    expect(args.p_month).toBe(month + "-01");
    const previous = bills.find((bill) => bill.kind === args.p_kind && bill.month === args.p_month);
    expect(args.p_version).toBe(previous?.version ?? 0);
    if (args.p_kind === "electricity") expect(args).toMatchObject({ p_units: previous ? 123.45 : 100, p_rate: 7.25, p_amount: null });
    else expect(args).toMatchObject({ p_units: null, p_rate: null, p_amount: previous ? 346 : 250.5 });
    const bill: UtilityBill = { id: args.p_kind, kind: args.p_kind, unit_id: args.p_unit, month: args.p_month,
      consumed_units: args.p_units, unit_rate: args.p_rate, amount: args.p_kind === "electricity" ? Math.round(args.p_units * args.p_rate * 100) / 100 : args.p_amount,
      paid_on: null, payment_mode: null, payment_note: "", version: args.p_version + 1 };
    if (previous) Object.assign(previous, bill); else bills.push(bill);
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(bill.id) });
  });
  await page.route("**/rest/v1/rpc/set_utility_payment", async (route) => {
    const args = route.request().postDataJSON();
    const bill = bills.find((bill) => bill.id === args.p_bill)!;
    expect(args.p_version).toBe(bill.version);
    if (args.p_paid_on === null) expect(args.p_note).toBe("Wrong payment entry");
    Object.assign(bill, { paid_on: args.p_paid_on, payment_mode: args.p_mode, payment_note: args.p_note, version: bill.version + 1 });
    await route.fulfill({ contentType: "application/json", body: "null" });
  });
  await page.getByRole("button", { name: "Utilities", exact: true }).filter({ visible: true }).click();
  const section = page.getByRole("region", { name: "Utility bills", exact: true });
  const dialog = page.getByRole("dialog");
  await expect(section.getByText("No default rate set.", { exact: false })).toBeVisible();
  await expect(section.getByLabel("Utility usage month", { exact: true })).toHaveValue(month);
  await section.getByRole("button", { name: "Add bill", exact: true }).click();
  await dialog.getByLabel("Consumed electricity units (kWh)", { exact: false }).fill("100");
  await dialog.getByLabel("Rate (₹ per unit / kWh)", { exact: true }).fill("7.25");
  await expect(dialog.getByRole("status")).toContainText("₹725.00");
  await dialog.getByRole("button", { name: "Save bill", exact: true }).click();
  await expect(section.getByRole("table")).toContainText("₹725.00");
  await section.getByRole("button", { name: "Import electricity CSV", exact: true }).click();
  await dialog.locator('input[type="file"]').setInputFiles({ name: "Electricity Bill.csv", mimeType: "text/csv",
    buffer: Buffer.from("Apartment Name,Flat Number,Meter Readings\nTest property,T1,123.45") });
  await expect(dialog.getByRole("button", { name: /Import.*valid electricity bills/ })).toBeDisabled();
  await dialog.getByLabel("Import electricity rate (₹ per unit)", { exact: false }).fill("7.25");
  await expect(dialog.getByText("Update unpaid bill (previously ₹725.00)")).toBeVisible();
  await dialog.getByRole("button", { name: "Import 1 valid electricity bills", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("1 electricity bills saved");
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(section.getByRole("table")).toContainText("₹895.01");
  await section.getByRole("tab", { name: "Water", exact: true }).click();
  await section.getByRole("button", { name: "Add bill", exact: true }).click();
  await dialog.getByLabel("Water bill amount (₹)", { exact: true }).fill("250.50");
  await dialog.getByRole("button", { name: "Save bill", exact: true }).click();
  await expect(section.getByRole("table")).toContainText("₹250.50");
  const waterFile = { name: "water Bill.csv", mimeType: "text/csv", buffer: Buffer.from("Apartment Name,Unit Number,Water Bill(Rs)\nTest property,T1,346") };
  for (const previousAmount of ["250.50", "346.00"]) {
    await section.getByRole("button", { name: "Import water CSV", exact: true }).click();
    await expect(dialog).toHaveAccessibleName("Import water bills");
    await expect(dialog.getByLabel("Import electricity rate", { exact: false })).toHaveCount(0);
    await dialog.locator('input[type="file"]').setInputFiles(waterFile);
    await expect(dialog.getByText(`Update unpaid bill (previously ₹${previousAmount})`)).toBeVisible();
    await dialog.getByRole("button", { name: "Import 1 valid water bills", exact: true }).click();
    await expect(dialog.getByRole("status")).toContainText("1 water bills saved");
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
  }
  expect(bills.filter((bill) => bill.kind === "water")).toHaveLength(1);
  await expect(section.getByRole("table")).toContainText("₹346.00");
  await section.getByRole("button", { name: "Record payment", exact: true }).click();
  await dialog.getByRole("combobox", { name: "Payment mode", exact: true }).selectOption("upi");
  await dialog.getByRole("button", { name: "Confirm full payment", exact: true }).click();
  await expect(section.getByRole("table")).toContainText("Paid");
  await expect(section.getByRole("table")).toContainText("UPI");
  await section.getByRole("button", { name: "Import water CSV", exact: true }).click();
  await dialog.locator('input[type="file"]').setInputFiles(waterFile);
  await expect(dialog.getByText(/Bill is already paid/)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Import 0 valid water bills", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Close dialog", exact: true }).click();
  await section.getByRole("button", { name: "Reverse payment", exact: true }).click();
  await dialog.getByLabel("Reason for reversal", { exact: true }).fill("Wrong payment entry");
  await dialog.getByRole("button", { name: "Reverse payment", exact: true }).click();
  await expect(section.getByRole("table")).toContainText("Due");
  await section.getByLabel("Utility usage month", { exact: true }).fill("2020-01");
  await expect(section.getByRole("table")).toContainText("Not entered");
  await section.getByLabel("Utility usage month", { exact: true }).fill(month);
  await expect(section.getByRole("table")).toContainText("₹346.00");
  await section.getByRole("tab", { name: "Electricity", exact: true }).click();
  await expect(section.getByRole("table")).toContainText("₹895.01");
  await page.getByRole("button", { name: /^Rent/ }).filter({ visible: true }).click();
  const rent = page.getByRole("region", { name: "Monthly rent", exact: true });
  await expect(rent.getByRole("tabpanel")).toContainText("₹11,241.01");
  await expect(rent.getByRole("tabpanel")).toContainText("Final monthly bill");
  const pendingExport = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export month", exact: true }).click();
  const exported = await pendingExport;
  const chunks = [];
  for await (const chunk of (await exported.createReadStream())!) chunks.push(Buffer.from(chunk));
  const csv = Buffer.concat(chunks).toString("utf8");
  expect(csv).toContain('"Base rent","Electricity","Water","Total charges","Collected","Balance due","Bill status"');
  expect(csv).toContain('"10000","895.01","346","11241.01","0","11241.01","Final"');
  expect(csv).toContain('"Utility usage month"');
  expect(csv).toContain(`"Final","${month}-01"`);
  await rent.getByRole("button", { name: "Record rent payment", exact: true }).click();
  await dialog.getByRole("button", { name: "Save payment", exact: true }).click();
  await expect(rent.getByRole("tab", { name: "Due 1", exact: true })).toBeVisible();
  await expect(rent.getByRole("tabpanel")).toContainText("₹1,241.01");
  await rent.getByRole("button", { name: "Record electricity payment", exact: true }).click();
  await dialog.getByRole("button", { name: "Confirm full payment", exact: true }).click();
  await expect(rent.getByRole("tabpanel").locator("dt").filter({ hasText: "Balance due" }).locator("+ dd")).toHaveText("₹346");
  await rent.getByRole("button", { name: "Record water payment", exact: true }).click();
  await dialog.getByRole("button", { name: "Confirm full payment", exact: true }).click();
  await expect(rent.getByRole("tab", { name: "Paid 1", exact: true })).toBeVisible();
  await rent.getByRole("tab", { name: "Paid 1", exact: true }).click();
  await expect(rent.getByRole("tabpanel")).toContainText("₹11,241.01");
  await expect(rent.getByRole("button", { name: /Record .* payment/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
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
test("manual rent email shows submission/errors and disappears after a fresh paid balance", async ({ page }) => {
  await page.clock.install();
  const { fixture, today } = await signedIn(page);
  Object.assign(fixture.tenants[0] as object, { email: "resident@example.test" });
  await page.clock.fastForward(30_001);
  await page.getByRole("button", { name: "Rent", exact: true }).filter({ visible: true }).click();
  const section = page.getByRole("region", { name: "Monthly rent", exact: true });
  const button = section.getByRole("button", { name: "Send email alert", exact: true });
  await expect(button).toBeEnabled();
  let submissions = 0;
  await page.route("**/api/alerts/tenant", async (route) => {
    submissions++;
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    expect(route.request().postDataJSON()).toEqual({ unitId: "u1", month: today.slice(0, 7) + "-01" });
    await route.fulfill({ status: submissions === 2 ? 502 : 200, contentType: "application/json", body: JSON.stringify(submissions === 2 ? { error: "Email submission could not be confirmed." } : { alreadySent: submissions > 1 }) });
  });
  await button.click();
  await expect(section.getByRole("status").filter({ hasText: "Email submitted" })).toBeVisible();
  await expect(button).toBeEnabled();
  await button.click();
  await expect(section.getByRole("alert")).toContainText("Email submission could not be confirmed");
  await expect(button).toBeEnabled();
  await button.click();
  await expect(section.getByRole("status").filter({ hasText: "already submitted today" })).toBeVisible();
  fixture.payments.push({ id: "remote", rent_record_id: "r1", amount: 10000, paid_on: today, mode: "bank", voided_at: null });
  await page.clock.fastForward(30_001);
  await expect(button).toHaveCount(0);
  await section.getByRole("tab", { name: "Paid 1", exact: true }).click();
  await expect(button).toHaveCount(0);
});

test("owner previews a tenant payment link without sending email or changing payments", async ({ page }) => {
  const { fixture, calls, today } = await signedIn(page);
  await page.getByRole("button", { name: "Rent", exact: true }).filter({ visible: true }).click();
  const section = page.getByRole("region", { name: "Monthly rent", exact: true });
  const before = structuredClone(fixture.payments);
  let emails = 0;
  await page.route("**/api/alerts/tenant", async (route) => { emails++; await route.abort(); });
  await page.route("**/api/payments/demo", async (route) => {
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    expect(route.request().postDataJSON()).toEqual({ action: "create", unitId: "u1", month: today.slice(0, 7) + "-01" });
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ url: "https://bhara.example.test/pay#test-bill-link" }) });
  });
  await section.getByRole("button", { name: "Preview test payment" }).click();
  await expect(section.getByRole("link", { name: "Open test checkout" })).toHaveAttribute("href", "https://bhara.example.test/pay#test-bill-link");
  await expect(section.getByRole("status").filter({ hasText: "Test link ready" })).toContainText("No email was sent and no payment was recorded");
  expect(emails).toBe(0); expect(fixture.payments).toEqual(before);
  expect(calls.some((call) => call.name === "save_payment")).toBe(false);
});

test("monthly rent moves a resident from Due to Paid immediately after recording payment", async ({ page }) => {
  await signedIn(page);
  await page.getByRole("button", { name: "Rent", exact: true }).filter({ visible: true }).click();
  const section = page.getByRole("region", { name: "Monthly rent", exact: true });
  await expect(section.getByRole("tab", { name: "Due 1", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(section.getByRole("tabpanel")).toContainText("Test resident");
  await section.getByRole("button", { name: "Record rent payment", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save payment", exact: true }).click();
  await expect(section.getByRole("tab", { name: "Due 0", exact: true })).toBeVisible();
  await expect(section.getByRole("tabpanel")).toContainText("All monthly bills are settled");
  await section.getByRole("tab", { name: "Paid 1", exact: true }).click();
  await expect(section.getByRole("tabpanel")).toContainText("Test resident");
  await expect(section.getByRole("tabpanel")).toContainText("Test property · Flat T1");
  await expect(section.getByRole("button", { name: "Record rent payment", exact: true })).toHaveCount(0);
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
  await expect(section.getByRole("tabpanel")).toContainText("No bills for this month");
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
test("apartment management creates a building, adds its flat and controls vacancy from the table", async ({ page }) => {
  const { calls } = await signedIn(page);
  await page.getByRole("button", { name: /^Units/ }).filter({ visible: true }).click();
  await expect(page.getByLabel("Selected month", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Add apartment", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Apartment name", { exact: true }).fill(" test property ");
  await dialog.getByRole("button", { name: "Add apartment", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("already exists");
  expect(calls.some((call) => call.name === "create_apartment")).toBe(false);
  await dialog.getByLabel("Apartment name", { exact: true }).fill("New building");
  await dialog.getByRole("button", { name: "Add apartment", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Select apartment", exact: true })).toHaveValue("a2");
  await expect(page.getByText("No flats in this apartment yet", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add unit", exact: true }).click();
  await expect(dialog.getByRole("combobox", { name: "Apartment name", exact: true })).toHaveValue("New building");
  await dialog.getByLabel("Room / flat number", { exact: true }).fill("201");
  await dialog.getByLabel("Unit type", { exact: true }).fill("2BHK");
  await dialog.getByLabel("Monthly rent (₹)", { exact: true }).fill("12000");
  await dialog.getByRole("button", { name: "Add unit", exact: true }).click();
  const row = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "201", exact: true }) });
  await expect(row).toContainText("2BHK");
  await expect(row.getByText("Vacant", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Mark occupied", exact: true }).click();
  await dialog.getByLabel("Tenant name", { exact: true }).fill("New resident");
  await dialog.getByLabel("Phone number", { exact: true }).fill("9000000002");
  await dialog.getByRole("button", { name: "Add tenant", exact: true }).click();
  await expect(row.getByText("Occupied", { exact: true })).toBeVisible();
  await expect(row).toContainText("New resident");
  await page.getByRole("button", { name: "Tenants", exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole("region", { name: "Tenants", exact: true }).getByRole("row", { name: /New resident/ })).toContainText("201");
  await page.getByRole("button", { name: /^Units/ }).filter({ visible: true }).click();
  await row.getByRole("button", { name: "Mark vacant", exact: true }).click();
  await dialog.getByRole("button", { name: "Confirm move-out", exact: true }).click();
  await expect(row.getByText("Vacant", { exact: true })).toBeVisible();
  await expect(row).not.toContainText("New resident");
  expect(calls.find((call) => call.name === "create_unit")?.args.p_apartment).toBe("New building");
  expect(calls.find((call) => call.name === "move_out")?.args.p_unit).toBe("u2");
  await page.getByRole("combobox", { name: "Select apartment", exact: true }).selectOption("a1");
  await expect(page.getByRole("rowheader", { name: "T1", exact: true })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "201", exact: true })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: /^Units/ }).filter({ visible: true }).click();
  await page.getByRole("combobox", { name: "Select apartment", exact: true }).selectOption("a2");
  await expect(row.getByText("Vacant", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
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
test("Table 1 unit sheet fills apartment groups and uses reviewed rent settings", async ({ page }) => {
  const { calls, today } = await signedIn(page);
  await page.getByRole("button", { name: /^Units/ }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator('input[type="file"]').setInputFiles({ name: "Sheet 2-Table 1.csv", mimeType: "text/csv", buffer: Buffer.from("Table 1\r\nApartment Name,Unit Number,Type\r\nNew Building,101,2BHK\r\n,102,3BHK\r\nAnother Building,101,1BHK") });
  await expect(dialog.getByText("New Building · 102 · 3BHK", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Import.*valid rows/ })).toBeDisabled();
  await dialog.getByLabel("Default monthly rent (₹)", { exact: false }).fill("8000");
  await dialog.getByLabel("Monthly rent (₹), line 4", { exact: true }).fill("12000");
  await expect(dialog.getByLabel("Track vacancy from", { exact: false })).toHaveValue(today);
  await dialog.getByRole("button", { name: "Import 3 valid rows", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("3 units imported");
  expect(calls.find((call) => call.name === "import_units")?.args.p_rows).toMatchObject([
    { apartment_name: "New Building", flat_number: "101", room_type: "2BHK", allotted_rent: 8000, start_date: today, resident_name: "" },
    { apartment_name: "New Building", flat_number: "102", room_type: "3BHK", allotted_rent: 12000 },
    { apartment_name: "Another Building", flat_number: "101", room_type: "1BHK", allotted_rent: 8000 },
  ]);
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("combobox", { name: "Select apartment", exact: true }).selectOption({ label: "New Building" });
  await expect(page.getByRole("rowheader", { name: "101", exact: true })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "102", exact: true })).toBeVisible();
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

test("delivery log scrolls vertically and keeps every page reachable", async ({ page }) => {
  const { fixture, today } = await signedIn(page);
  fixture.notification_log = Array.from({ length: 21 }, (_, i) => ({ id: `log${i}`, channel: "email", status: "failed", created_at: `${today}T12:00:${String(i).padStart(2, "0")}Z`, error: `Attempt ${i}: ${"LongDeliveryError".repeat(8)}` }));
  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).filter({ visible: true }).click();
  const log = page.getByRole("region", { name: "Delivery log entries", exact: true });
  expect(await log.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  expect(await log.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  expect((await log.boundingBox())!.height).toBeLessThanOrEqual(448);
  await log.focus();
  await page.keyboard.press("PageDown");
  await expect.poll(() => log.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  const pagination = log.getByRole("navigation", { name: "Delivery log pagination" });
  await pagination.getByRole("button", { name: "Next" }).click();
  await expect(pagination).toContainText("Showing 11–20 of 21");
  await pagination.getByRole("button", { name: "Next" }).click();
  await expect(log).toContainText("Attempt 0:");
  await expect(pagination).toContainText("Showing 21–21 of 21");
});

test("pagination limits lists to ten entries and preserves filters, exports, and totals", async ({ page }) => {
  const { fixture, today } = await signedIn(page);
  const month = today.slice(0, 7) + "-01";
  for (let i = 2; i <= 21; i++) {
    fixture.units.push({ ...(fixture.units[0] as object), id: `u${i}`, flat_number: `T${i}` });
    fixture.tenants.push({ ...(fixture.tenants[0] as object), id: `tenant${i}`, full_name: `Resident ${i}` });
    fixture.tenancies.push({ ...(fixture.tenancies[0] as object), id: `t${i}`, unit_id: `u${i}`, tenant_id: `tenant${i}` });
    fixture.rent_records.push({ ...(fixture.rent_records[0] as object), id: `r${i}`, unit_id: `u${i}`, tenancy_id: `t${i}` });
    fixture.rent_records.push({ ...(fixture.rent_records[0] as object), id: `historic${i}`, month: shiftMonth(month, 1 - i) });
  }
  fixture.notification_log = Array.from({ length: 21 }, (_, i) => ({ id: `log${i}`, channel: "email", status: "failed", created_at: `${today}T12:00:${String(i).padStart(2, "0")}Z`, error: `Attempt ${i}` }));
  await page.reload();
  async function navigate(tab: string) {
    await page.getByRole("button", { name: new RegExp(`^${tab}(?:\\s|$)`) }).filter({ visible: true }).click();
  }
  for (const [tab, label, selector] of [
    ["Units", "Flats", ".units-table tbody tr"],
    ["Tenants", "Tenants", ".units-table tbody tr"],
    ["Rent", "Rent", ".rent-row"],
    ["Utilities", "electricity bills", ".units-table tbody tr"],
    ["History", "History", ".history-table tbody tr"],
    ["Settings", "Delivery log", ".delivery-log > div"],
  ]) {
    await navigate(tab);
    const pagination = page.getByRole("navigation", { name: `${label} pagination`, exact: true });
    await expect(pagination).toContainText("Showing 1–10 of 21");
    await expect(page.locator(selector)).toHaveCount(10);
    await expect(pagination.getByRole("button", { name: "Previous" })).toBeDisabled();
    await pagination.getByRole("button", { name: "Next" }).click();
    await expect(pagination).toContainText("Showing 11–20 of 21");
    await expect(page.locator(selector)).toHaveCount(10);
    if (tab === "Tenants") {
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: "Export tenants CSV" }).click();
      const stream = await (await download).createReadStream();
      let csv = "";
      for await (const chunk of stream!) csv += chunk.toString();
      expect(csv.trim().split(/\r?\n/)).toHaveLength(22);
    }
    if (tab === "Rent") await expect(page.locator(".rent-summary")).toContainText("₹2,10,000");
    await pagination.getByRole("button", { name: "Next" }).click();
    await expect(page.locator(selector)).toHaveCount(1);
    await expect(pagination).toContainText("Page 3 of 3");
    await expect(pagination.getByRole("button", { name: "Next" })).toBeDisabled();
    await pagination.getByRole("button", { name: "Previous" }).click();
    await expect(pagination).toContainText("Page 2 of 3");
    if (tab === "Units" || tab === "Tenants") {
      await page.getByRole("textbox", { name: `Search ${tab.toLowerCase()}` }).fill("T2");
      await expect(page.locator(selector)).toHaveCount(3);
      await expect(pagination).toHaveCount(0);
      await page.getByRole("textbox", { name: `Search ${tab.toLowerCase()}` }).fill("");
      await expect(pagination).toContainText("Page 1 of 3");
    }
    if (tab === "Utilities") {
      await page.getByRole("tab", { name: "Water", exact: true }).click();
      await expect(page.getByRole("navigation", { name: "water bills pagination" })).toContainText("Page 1 of 3");
      await expect(page.locator(selector)).toHaveCount(10);
    }
    if (tab === "Settings") {
      const reminders = page.getByRole("region", { name: "Tenant bill reminders" });
      await expect(reminders.locator(".record-row, .reminder-issues")).toHaveCount(0);
      await expect(reminders.getByRole("button", { name: "Save tenant reminder settings" })).toBeVisible();
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
  const logPagination = page.getByRole("navigation", { name: "Delivery log pagination" });
  await logPagination.getByRole("button", { name: "Next" }).click();
  fixture.notification_log = fixture.notification_log.slice(0, 11);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(logPagination).toContainText("Showing 11–11 of 11");
  await expect(logPagination.getByRole("button", { name: "Next" })).toBeDisabled();
  fixture.notification_log = [];
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(logPagination).toHaveCount(0);
  await expect(page.locator(".delivery-log .subtle-box")).toBeVisible();
});

test("owner schedules and cancels overdue emails in IST without sending immediately", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  const { fixture, today } = await signedIn(page);
  Object.assign(fixture.tenants[0] as object, { email: "resident@example.test", reminder_email: true });
  fixture.scheduled_tenant_emails = [];
  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).filter({ visible: true }).click();
  const section = page.getByRole("region", { name: "Scheduled overdue emails" });
  await expect(section.getByRole("button", { name: "Schedule 1 emails", exact: true })).toBeDisabled();
  fixture.settings = [{ id: 1, email_scheduler_checked_at: new Date().toISOString() }];
  await page.getByRole("button", { name: "Refresh schedules" }).click();
  await expect(section.getByRole("button", { name: "Schedule 1 emails", exact: true })).toBeEnabled();
  const later = new Date(`${today}T12:00:00Z`); later.setUTCDate(later.getUTCDate() + 10);
  const date = later.toISOString().slice(0, 10);
  const deliveryCalls: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/api/alerts/")) deliveryCalls.push(request.url()); });
  await page.route("**/rest/v1/rpc/schedule_tenant_emails", async (route) => {
    const args = route.request().postDataJSON();
    expect(args.p_scheduled_at).toBe(`${date}T04:00:00.000Z`);
    expect(args.p_month).toBe(today.slice(0, 7) + "-01");
    expect(args.p_recipients).toEqual([{ unit_id: "u1", tenant_id: "tenant1" }]);
    fixture.scheduled_tenant_emails.push({ id: "job1", batch_id: args.p_batch, unit_id: "u1", tenant_id: "tenant1", billing_month: args.p_month, scheduled_at: args.p_scheduled_at, status: "pending", error: null });
    await route.fulfill({ contentType: "application/json", body: "1" });
  });
  await page.route("**/rest/v1/rpc/cancel_scheduled_emails", async (route) => {
    Object.assign(fixture.scheduled_tenant_emails[0] as object, { status: "cancelled" });
    await route.fulfill({ contentType: "application/json", body: "1" });
  });
  await section.getByLabel("Email delivery date (IST)", { exact: true }).fill(date);
  await section.getByLabel("Email delivery time (IST)", { exact: true }).fill("09:30");
  await section.getByRole("button", { name: "Schedule 1 emails", exact: true }).click();
  await expect(section.getByText(`1 emails scheduled for ${date} at 09:30 IST.`, { exact: false })).toBeVisible();
  await section.locator("summary").click();
  await expect(section.getByText("Test property · Flat T1")).toBeVisible();
  await section.getByRole("button", { name: "Cancel pending emails" }).click();
  await expect(section.getByText("cancelled", { exact: true })).toBeVisible();
  expect(deliveryCalls).toEqual([]);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test("dashboard shows clear tenant balances and clears follow-up after arrears are settled", async ({ page }, testInfo) => {
  if (testInfo.project.name === "mobile") await page.setViewportSize({ width: 320, height: 844 });
  const { fixture, today } = await signedIn(page);
  const month = today.slice(0, 7) + "-01";
  const previous = shiftMonth(month, -1), older = shiftMonth(month, -2);
  for (const [i, period] of [older, previous].entries()) {
    fixture.rent_records.push({ ...(fixture.rent_records[0] as object), id: `old${i}`, month: period, due_date: period.slice(0, 7) + "-05" });
    for (const bill of fixture.utility_bills.slice(0, 2) as UtilityBill[]) fixture.utility_bills.push({ ...bill, id: `${bill.kind}-old${i}`, month: shiftMonth(period, -1) });
  }
  Object.assign(fixture.rent_records[0] as object, { amount_due: 0 });
  Object.assign(fixture.tenancies[0] as object, { start_date: older });
  for (let i = 2; i <= 11; i++) {
    fixture.units.push({ ...(fixture.units[0] as object), id: `u${i}`, flat_number: `T${i}` });
    fixture.tenants.push({ ...(fixture.tenants[0] as object), id: `tenant${i}`, full_name: `Resident ${i}` });
    fixture.tenancies.push({ ...(fixture.tenancies[0] as object), id: `t${i}`, tenant_id: `tenant${i}`, unit_id: `u${i}` });
    fixture.rent_records.push({ ...(fixture.rent_records[0] as object), id: `r${i}`, tenancy_id: `t${i}`, unit_id: `u${i}`, amount_due: 10000 });
    for (const bill of fixture.utility_bills.slice(0, 2) as UtilityBill[]) fixture.utility_bills.push({ ...bill, id: `${bill.kind}-${i}`, unit_id: `u${i}` });
  }
  await page.reload();
  const analysis = page.getByRole("region", { name: "Tenant payment analysis", exact: true });
  const followUp = analysis.locator(".analysis-danger");
  await expect(followUp).toHaveCount(1);
  await expect(followUp).toContainText("2 consecutive months unpaid");
  await expect(followUp.locator(".analysis-balance-row")).toContainText("₹20,000");
  await expect(analysis.locator(".analysis-tenant")).toHaveCount(10);
  await expect(analysis.locator(".analysis-summary")).toContainText("₹1,20,000");
  await expect(analysis.locator(".analysis-history[open]")).toHaveCount(0);
  await followUp.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(followUp.locator("details")).toHaveAttribute("open", "");
  const oldBill = followUp.getByRole("region", { name: new Date(`${older}T12:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" }), exact: true });
  await expect(oldBill).toContainText("Total bill");
  await expect(oldBill).toContainText("Left to pay");
  await expect(oldBill).toContainText("Rent: ₹10,000");
  await expect(oldBill).toContainText("Electricity: ₹0");
  await followUp.getByRole("button", { name: "View flat details" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await analysis.getByRole("navigation", { name: "Tenant analysis pagination" }).getByRole("button", { name: "Next" }).click();
  await expect(analysis.locator(".analysis-tenant")).toHaveCount(1);
  await analysis.getByRole("combobox", { name: "Show", exact: true }).selectOption("danger");
  await expect(analysis.locator(".analysis-tenant")).toHaveCount(1);
  await expect(analysis.locator(".analysis-summary")).toContainText("₹20,000");
  await expect(followUp).toContainText("Test resident");
  await analysis.screenshot({ path: testInfo.outputPath("tenant-analysis.png") });
  fixture.payments.push({ id: "settled-old", rent_record_id: "old0", amount: 10000, paid_on: today, mode: "bank", voided_at: null, reference: "", note: "", void_reason: null });
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(analysis.locator(".analysis-danger")).toHaveCount(0);
  await expect(analysis.getByText("No tenants match these filters.")).toBeVisible();
  await analysis.getByRole("combobox", { name: "Show", exact: true }).selectOption("all");
  await analysis.getByLabel("Find a tenant", { exact: true }).fill("Resident 11");
  await expect(analysis.locator(".analysis-tenant")).toHaveCount(1);
  await expect(analysis.locator(".analysis-tenant h3")).toHaveText("Resident 11");
  fixture.utility_bills = fixture.utility_bills.filter((bill) => (bill as UtilityBill).id !== "water-11");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(analysis.locator(".analysis-balance-row")).toContainText("Needs checking");
  await analysis.getByRole("combobox", { name: "Show", exact: true }).selectOption("review");
  await expect(analysis.locator(".analysis-tenant")).toHaveCount(1);
  await analysis.locator(".analysis-history summary").click();
  await expect(analysis.locator(".analysis-history")).toContainText("Missing water bill");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);

});
