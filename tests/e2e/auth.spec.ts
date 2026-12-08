import { expect, test, type Page } from "playwright/test";

async function setup(page: Page, options: { signupSession?: boolean; signInError?: string; authUnavailable?: boolean; profileUpdateError?: string; pendingEmail?: boolean } = {}) {
  const user = { id: "00000000-0000-4000-8000-000000000002", email: "new@example.com", new_email: "", aud: "authenticated", role: "authenticated", user_metadata: {} as Record<string, unknown> };
  const token = `${Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })).toString("base64url")}.test`;
  const session = { access_token: token, refresh_token: "test-refresh", expires_in: 3600, token_type: "bearer", user };
  const calls: { path: string; body: Record<string, unknown> | null }[] = [];
  await page.route("https://bhara-test.supabase.co/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    calls.push({ path, body: route.request().postDataJSON() });
    let body: unknown = [];
    let status = 200;
    if (path === "/auth/v1/signup") body = options.signupSession ? session : user;
    else if (path === "/auth/v1/token") {
      if (options.signInError) {
        status = 400;
        body = { error_code: options.signInError, msg: "Provider internal details" };
      } else body = session;
    } else if (path === "/auth/v1/user") {
      body = options.authUnavailable ? { msg: "Auth temporarily unavailable" } : user;
      if (options.authUnavailable) status = 503;
      else if (route.request().method() === "PUT") {
        if (options.profileUpdateError) {
          status = 400;
          body = { error_code: options.profileUpdateError, msg: "Provider internal details" };
        } else {
          const attributes = route.request().postDataJSON();
          if (attributes.data) user.user_metadata = { ...user.user_metadata, ...attributes.data };
          if (attributes.email) {
            if (options.pendingEmail) user.new_email = attributes.email;
            else user.email = attributes.email;
          }
        }
      }
    }
    else if (path === "/auth/v1/resend" || path === "/auth/v1/logout") body = {};
    else if (path.includes("/rpc/")) body = null;
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.goto("/");
  await expect(page.getByRole("form", { name: "Sign in" })).toBeVisible();
  return calls;
}

async function signIn(page: Page) {
  await page.getByLabel("Email address").fill("new@example.com");
  await page.getByLabel("Password", { exact: true }).fill("Password123!");
  await page.getByRole("form", { name: "Sign in" }).getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your rentals, at a glance." })).toBeVisible();
}

test("sign-in and sign-up fit a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await setup(page);
  for (const mode of ["Sign in", "Sign up"]) {
    await page.getByRole("button", { name: mode, exact: true }).first().click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    const action = page.getByRole("form").getByRole("button", { name: mode === "Sign in" ? "Sign in" : "Create account", exact: true });
    await action.scrollIntoViewIfNeeded();
    await expect(action).toBeInViewport();
  }
});

test("personal details can be created, edited, read after reload, and deleted with confirmation", async ({ page }) => {
  await setup(page);
  await signIn(page);
  await page.getByRole("button", { name: "My profile", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "My profile" });
  await dialog.getByLabel("Full name", { exact: true }).fill("First Name");
  await dialog.getByLabel("Phone number", { exact: true }).fill("+91 98765 43210");
  await dialog.getByLabel("Street address", { exact: true }).fill("12 Main Street");
  await dialog.getByLabel("City", { exact: true }).fill("Kolkata");
  await dialog.getByLabel("State or region", { exact: true }).fill("West Bengal");
  await dialog.getByLabel("Postal code", { exact: true }).fill("700001");
  await dialog.getByLabel("Country", { exact: true }).fill("India");
  await dialog.getByRole("button", { name: "Save personal details" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Personal details saved.");
  await dialog.getByLabel("Full name", { exact: true }).fill("Updated Name");
  await dialog.getByRole("button", { name: "Save personal details" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Personal details saved.");
  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).filter({ visible: true }).click();
  await page.getByRole("button", { name: "Edit profile", exact: true }).click();
  await expect(dialog.getByLabel("Full name", { exact: true })).toHaveValue("Updated Name");
  await expect(dialog.getByLabel("Country", { exact: true })).toHaveValue("India");
  await dialog.getByRole("button", { name: "Delete personal details", exact: true }).click();
  await dialog.getByRole("button", { name: "Cancel deletion" }).click();
  await expect(dialog.getByLabel("Full name", { exact: true })).toHaveValue("Updated Name");
  await dialog.getByRole("button", { name: "Delete personal details", exact: true }).click();
  await dialog.getByRole("button", { name: "Confirm delete details" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Personal details deleted.");
  await expect(dialog.getByLabel("Full name", { exact: true })).toHaveValue("");
  await page.reload();
  await page.getByRole("button", { name: "My profile", exact: true }).click();
  await expect(dialog.getByLabel("Full name", { exact: true })).toHaveValue("");
  await dialog.getByText("Change email address", { exact: true }).click();
  await expect(dialog.getByText("Current email: new@example.com")).toBeVisible();
});

test("profile failures preserve edits and account credential changes handle pending confirmation", async ({ page }) => {
  const options = { profileUpdateError: "request_timeout", pendingEmail: true };
  const calls = await setup(page, options);
  await signIn(page);
  await page.getByRole("button", { name: "My profile", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "My profile" });
  await dialog.getByLabel("Full name", { exact: true }).fill("Keep my edits");
  await dialog.getByRole("button", { name: "Save personal details" }).click();
  await expect(dialog.getByRole("alert")).toContainText("timed out");
  await expect(dialog.getByLabel("Full name", { exact: true })).toHaveValue("Keep my edits");
  options.profileUpdateError = "";
  await dialog.getByRole("button", { name: "Save personal details" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Personal details saved.");
  await dialog.getByText("Change email address", { exact: true }).click();
  await dialog.getByLabel("New email address", { exact: true }).fill("next@example.com");
  await dialog.getByRole("button", { name: "Update email", exact: true }).click();
  await expect(dialog.getByText("Email change requested.", { exact: false })).toBeVisible();
  await expect(dialog.getByText("Current email: new@example.com")).toBeVisible();
  await dialog.getByText("Change password", { exact: true }).click();
  await dialog.getByLabel("Current password", { exact: true }).fill("Password123!");
  await dialog.getByLabel("New password", { exact: true }).fill("NewPassword123!");
  await dialog.getByLabel("Confirm new password", { exact: true }).fill("different");
  await dialog.getByRole("button", { name: "Update password", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Passwords do not match.");
  expect(calls.some((call) => call.body?.password === "NewPassword123!")).toBe(false);
  await dialog.getByLabel("Confirm new password", { exact: true }).fill("NewPassword123!");
  await dialog.getByRole("button", { name: "Update password", exact: true }).click();
  await expect(dialog.getByText("Password updated.", { exact: false })).toBeVisible();
  await expect(dialog.getByLabel("New password", { exact: true })).toHaveValue("");
  expect(calls.find((call) => call.body?.password === "NewPassword123!")?.body).toMatchObject({ current_password: "Password123!" });
  expect(calls.some((call) => call.path.includes("/admin/"))).toBe(false);
});

test("sign-up validates passwords and sends a confirmation without granting access", async ({ page }) => {
  const calls = await setup(page);
  await page.getByRole("button", { name: "Sign up", exact: true }).click();
  await page.getByLabel("Email address", { exact: true }).fill("new@example.com");
  await page.getByLabel("Password", { exact: true }).fill("Password123!");
  await page.getByLabel("Confirm password", { exact: true }).fill("different");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("alert")).toHaveText("Passwords do not match.");
  expect(calls.filter((call) => call.path === "/auth/v1/signup")).toHaveLength(0);
  await page.getByLabel("Confirm password", { exact: true }).fill("Password123!");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("status")).toContainText("Check your email");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("form", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByLabel("Confirm password", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Email address", { exact: true })).toHaveValue("new@example.com");
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
  expect(calls.find((call) => call.path === "/auth/v1/signup")?.body?.data).toEqual({});
  expect(calls.some((call) => call.path.startsWith("/rest/"))).toBe(false);
  await page.getByRole("button", { name: "Resend confirmation email" }).click();
  await expect(page.getByRole("status")).toContainText("Check your email");
  expect(calls.find((call) => call.path === "/auth/v1/resend")?.body).toMatchObject({ email: "new@example.com", type: "signup" });
});

test("a new account opens the workspace without role approval and can sign out", async ({ page }) => {
  const calls = await setup(page, { signupSession: true });
  await page.getByRole("button", { name: "Sign up", exact: true }).click();
  await page.getByLabel("Email address", { exact: true }).fill("new@example.com");
  await page.getByLabel("Password", { exact: true }).fill("Password123!");
  await page.getByLabel("Confirm password", { exact: true }).fill("Password123!");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Your rentals, at a glance." })).toBeVisible();
  expect(calls.some((call) => call.path.includes("current_app_role"))).toBe(false);
  await page.getByRole("button", { name: "Settings", exact: true }).filter({ visible: true }).click();
  await page.getByRole("region", { name: "Account", exact: true }).getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("form", { name: "Sign in" })).toBeVisible();
});

test("an Auth outage keeps registration available without a successful logout", async ({ page }) => {
  const calls = await setup(page, { authUnavailable: true });
  await page.getByLabel("Email address").fill("new@example.com");
  await page.getByLabel("Password", { exact: true }).fill("Password123!");
  await page.getByRole("form", { name: "Sign in" }).getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Could not verify your session" })).toBeVisible();
  await page.getByRole("button", { name: "Sign up", exact: true }).click();
  await expect(page.getByRole("form", { name: "Sign up" })).toBeVisible();
  await page.getByLabel("Email address").fill("another@example.com");
  await page.getByLabel("Password", { exact: true }).fill("Password123!");
  await page.getByLabel("Confirm password", { exact: true }).fill("Password123!");
  const previousChecks = calls.filter((call) => call.path === "/auth/v1/user").length;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => calls.filter((call) => call.path === "/auth/v1/user").length).toBeGreaterThan(previousChecks);
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("Password123!");
  await expect(page.getByLabel("Confirm password", { exact: true })).toHaveValue("Password123!");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("status")).toContainText("Check your email");
  expect(calls.some((call) => call.path === "/auth/v1/logout")).toBe(false);
  expect(calls.some((call) => call.path.startsWith("/rest/"))).toBe(false);
});

test("a registered account signs in and restores its session after reload", async ({ page }) => {
  await setup(page);
  await page.getByLabel("Email address").fill("new@example.com");
  await page.getByLabel("Password", { exact: true }).fill("Password123!");
  await page.getByRole("form", { name: "Sign in" }).getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your rentals, at a glance." })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Your rentals, at a glance." })).toBeVisible();
});

for (const [code, message] of [
  ["invalid_credentials", "Incorrect email or password"],
  ["email_not_confirmed", "Confirm your email"],
  ["over_request_rate_limit", "Wait a few minutes"],
]) {
  test(`sign-in handles ${code} and allows retry`, async ({ page }) => {
    const calls = await setup(page, { signInError: code });
    await page.getByLabel("Email address").fill("new@example.com");
    await page.getByLabel("Password", { exact: true }).fill("Password123!");
    const submit = page.getByRole("form", { name: "Sign in" }).getByRole("button", { name: "Sign in", exact: true });
    await submit.click();
    await expect(page.getByRole("alert")).toContainText(message);
    await expect(submit).toBeEnabled();
    expect(calls.some((call) => call.path.startsWith("/rest/"))).toBe(false);
    await page.getByRole("button", { name: "Sign up", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
  });
}

test("offline submission stays on the form with a connection error", async ({ page, context }) => {
  const calls = await setup(page);
  await page.getByLabel("Email address").fill("new@example.com");
  await page.getByLabel("Password", { exact: true }).fill("Password123!");
  await context.setOffline(true);
  await page.getByRole("form", { name: "Sign in" }).getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("You are offline");
  expect(calls.some((call) => call.path === "/auth/v1/token")).toBe(false);
});

test("an expired confirmation link displays safe recovery instructions", async ({ page }) => {
  await setup(page);
  await page.goto("/#error=access_denied&error_code=otp_expired&error_description=internal-sensitive-detail");
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("confirmation link is invalid or expired");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText("internal-sensitive-detail")).toHaveCount(0);
});
