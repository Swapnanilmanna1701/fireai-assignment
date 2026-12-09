import { defineConfig, devices } from "playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  use: { baseURL: "http://127.0.0.1:3100", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "npm run dev -- --port 3100",
    url: "http://127.0.0.1:3100",
    reuseExistingServer: false,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "https://bhara-test.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      NEXT_PUBLIC_WEB_URL: "",
      DEMO_PAYMENTS_ENABLED: "true",
      DEMO_PAYMENT_SECRET: "playwright-only-demo-secret-not-for-production",
      DEMO_PAYMENT_BASE_URL: "http://127.0.0.1:3100",
      RAZORPAY_TEST_KEY_ID: "",
      RAZORPAY_TEST_KEY_SECRET: "",
    },
  },
});
