# Bhara

A phone-first rent and vacancy manager implementing **PRD: Bhara, Rent and Vacancy Manager** for Pitamatar Ashirbad, Uma Shaila Kuti, and Shristidhar Bhaban.

Next.js App Router, TypeScript, Supabase/Postgres, React Hook Form + Zod, Recharts, Tailwind, and accessible Radix/shadcn-style controls. The database starts empty. Property names are offered as form suggestions; no apartments, tenants, units, or payments are seeded.

## Run locally

Requires Node.js 22 or newer.

```sh
npm install
cp .env.example .env.local
npm run dev
```

Open **http://127.0.0.1:3000**. Without Supabase settings, this displays the empty workspace and setup guidance; it cannot save records. With Supabase configured, the welcome screen offers **Sign in** and **Sign up**. After email/password sign-up or sign-in, every account can use the shared rental workspace. There is no owner/admin role assignment or approval step.

Keep `.env.example` as a blank template: it is tracked by Git and Next.js does not load it. Put credentials in the ignored `.env.local` instead. If `.env.local` already exists, edit it rather than copying the template over it.

The main app is `src/components/bhara-app.tsx`. Authentication lives in `src/lib/auth.ts`, `src/lib/use-workspace-auth.ts`, and `src/lib/server-auth.ts`. Shared interface copy is in `src/lib/copy.ts`; pure money/date rules are in `src/lib/rules.ts`; the database migration is in `supabase/migrations/001_bhara.sql`.

## Connect Supabase

1. Use a dedicated Supabase project. For a new database, apply `001_bhara.sql`, `002_auth_rbac.sql`, and `003_simple_auth.sql` from `supabase/migrations`, in that order. For the existing installation with migrations 001 and 002 applied, run **only `003_simple_auth.sql`**. Migration 003 removes role checks and role-management functions, preserves rental/audit data, and refreshes the API schema cache. Previous migration files remain as installation history.
2. Enable email/password authentication and **Allow new users to sign up** in Supabase Auth. Turn **Confirm email OFF** for the requested email/password-to-JWT flow. Set **Authentication → URL Configuration → Site URL** to the app origin (`http://127.0.0.1:3000` locally, the HTTPS deployment URL in production). Confirmation email delivery is not required for this flow. SMTP configuration is separate from credential verification.
3. Fill `.env.local` with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (preferred), or `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Restart the development server after changing public environment values.
4. Choose **Sign up** to create an account and receive a session immediately, or **Sign in** with an existing email and password. No `app_users` insert, owner approval, or email-link step is needed. Supabase issues the JWT and refresh token; the app does not generate competing JWTs.

### Standard authentication

Supabase Auth verifies email/password credentials and handles user JWTs, session persistence, refresh, and sign-out. With Confirm email off, the email is an account identifier; ownership of that address is not verified. The app verifies the user with `getUser()` before showing data; server APIs independently verify bearer tokens. There is no `current_app_role()` call. Invalid/expired sessions, anonymous Auth accounts, and unauthenticated requests are rejected. No service key is exposed to the browser.

All signed-in email accounts have the same access to **one shared workspace**, including rental records, settings, imports, exports, backups, and notification controls. This is not a separate private portfolio for each account. Row Level Security remains enabled to exclude unauthenticated callers. Writes still use validated, audited RPCs; clients cannot directly update or delete payments. Scheduled jobs retain their server-only service key and cron secret.

The old `app_users` table is retained privately for historical data only; it no longer controls access and is excluded from application backups. Account access is managed through Supabase Authentication. Sign-out is available in the sidebar and **Settings → Account**, including mobile. It clears the current device's session; Supabase JWT/session expiry rules still apply to previously issued tokens.

Sign-up validates the email, an eight-character minimum password, and matching confirmation. Sign-in accepts existing passwords without imposing the signup minimum. Both forms prevent repeated submissions during a request and handle invalid credentials, unconfirmed emails, disabled signup, weak passwords, existing accounts, email delivery restrictions, rate limits, and network/service failures. Unknown provider errors show a safe generic message. **Resend confirmation email** works from either form. Confirmation links restore sessions; expired links show recovery instructions.

**Check your email** is a confirmation step, not an authentication error. When signup returns no session, the app switches to Sign in, preserves the email, and clears the password fields. Supabase may return the same outcome for an existing confirmed account to avoid revealing account existence; try Sign in if already registered. If no email arrives, check the account's confirmation status and Auth logs in the Supabase dashboard, then the project's Auth SMTP configuration. The default Supabase mail service restricts recipients to project-team addresses and has low send limits; configure [custom Auth SMTP](https://supabase.com/docs/guides/auth/auth-smtp) for other users. Application notification SMTP variables do not configure confirmation email delivery.

Sign-in and sign-up stay available if session verification fails. Background checks preserve form input, and account changes clear loaded rental records. If login succeeds but data requests report old role restrictions, apply migration 003 to the **same project** used by `.env.local`; do not rerun migration 001 over existing tables.

The app needs project keys, not a custom `JWT_SECRET` or an issued user's access token. Set `SUPABASE_SERVICE_ROLE_KEY` only on the server for scheduled jobs. See [Supabase email/password authentication](https://supabase.com/docs/guides/auth/passwords) and [Auth error codes](https://supabase.com/docs/guides/auth/debugging/error-codes).

### Personal profile

Open the account avatar or **Settings → Account → Edit profile** on desktop or mobile. The dedicated window loads the current account and lets users create, view, edit, or delete their optional full name, contact phone, street address, city, state/region, postal code, and country. Deletion requires confirmation and clears only these details; it does not delete the login or rental records.

Personal details live in the signed-in user's Supabase Auth metadata under `bhara_profile`. No new database migration or service-role browser access is required. They are not workspace rental records, authorization claims, or part of the rental backup. Contact phone is a profile field, not an SMS login identity. Other Auth metadata is preserved.

The same window supports email and password changes using [Supabase `updateUser`](https://supabase.com/docs/reference/javascript/auth-updateuser). Email changes may require confirmation at the old and new addresses, depending on the project's Auth settings; the UI shows pending changes without claiming the login address already changed. Password changes send the current password and validate the new password and confirmation. Supabase enforces the project's password security settings, including whether to require the current password. If recent authentication is required, sign out and sign in again. Offline, validation, rate-limit, and Auth failures leave the form available for correction or retry.

## Enter the real records

Use **Add unit** or **Import CSV** on Home and Units (desktop and mobile). For manual entry, enter the apartment name, room / flat number, unit type, monthly rent, and vacancy start date. Suggestions include **1BHK, 2BHK, 3BHK**, and **Small unit**; custom unit labels are accepted. Use the tenant move-in action after adding an occupied unit. Both entry methods share validation for unit details.

CSV import is also available under **Settings → Import CSV**. Download the blank template there, or use `public/rent_units.csv`. Expand **CSV format and examples** in the importer for sample rows. In Excel or Google Sheets, export as CSV; keep room numbers such as `001` formatted as text.

Standard template:

```csv
apartment_name,room_number,unit_type,monthly_rent,start_date,resident_name,phone,email
Example Apartments,101,1BHK,8000,2026-01-01,,,
Example Apartments,102,2BHK,12000,2026-01-01,,,
Example Apartments,103,3BHK,18000,2026-01-01,,,
```

- `apartment_name`, `room_number`, `unit_type`, `monthly_rent`, and `start_date` are required. Replace the example values with actual records.
- Older headers `flat_number`, `room_type`, and `allotted_rent` still work as aliases for room number, unit type, and monthly rent. Headers can be reordered; duplicate or unknown columns are rejected. Do not include both names for the same column.
- Unit types such as `1 bhk`, `2bhk`, and `3BHK` are normalized to `1BHK`, `2BHK`, and `3BHK` in both manual entry and import. Other labels remain supported.
- An occupied row needs `resident_name` and `phone`. Email is optional.
- For a vacant unit, leave the resident fields empty and use the vacancy start date.
- For an occupied unit, use the move-in date. Rent records are created from that month through the current month. If historical rent differed, adjust those month's records against the notebook before adding payments.
- Dates are `YYYY-MM-DD`, from 2000 through today in IST. Money is a non-negative whole-rupee amount, up to ₹1,00,00,000.
- Apartment/flat pairs are case-insensitively unique. Invalid and duplicate rows are reported. Valid rows can still be imported; each row is transactional.
- Import up to 500 rows / 2 MB. The intended setup is **17 units: 9 3BHK and 8 smaller units**. The split between buildings and the smaller unit's label must come from the owner.
- Do not upload tenant details, screenshots, backups, or credentials to a public repository.

No notebook, CSV, owner email, unit rents, or Supabase project was supplied with the PRD. Those are still required for live setup and reconciliation.

## Available workflows

- **Rent:** a dedicated monthly resident list with **Paid** and **Due** tabs, counts, expected/collected/outstanding totals, apartment and month filters, and a Record payment action. Due includes unpaid, part-paid, and overdue rent. Paid means the monthly balance is zero, including zero-charge rent records. Each row belongs to its billed tenancy, so former residents and tenant changes within a month remain accurate; vacant units without a rent record are excluded. Late payments settle their original rent month, and corrections/voids recalculate the tabs automatically.

- **Home:** month and apartment filters, expected/collected/due totals, collection rate, grouped status cards, overdue attention list, vacancy counts, and a history chart.
- **Units:** apartment/status/search filters; resident, tenancy, vacancy, payment, and audit histories; tap-to-call and manual WhatsApp links.
- **Payments:** prefilled balance, Cash/UPI/Bank, payment date, reference and note; multiple instalments; correction and void-with-reason. Repeat saves use an idempotency key. The database locks the rent record before checking its balance, preventing concurrent overpayment.
- **Tenancies:** move in/out, immediate move-in month rent, optional deposit, preserved history. Move-out preserves that month's bill. It cannot be backdated before an already generated later rent month; reconcile that history with the builder first rather than silently removing rent/payment records.
- **Rent changes:** apply from next month. Existing monthly snapshots stay unchanged. An individual month's amount can be adjusted, but cannot be reduced below recorded payments.
- **History:** recorded months only, 6/12/all-month chart, month CSV and full payment-history CSV. CSV exports neutralize spreadsheet formulas.
- **Settings:** notification channels, repeat gaps, due day, preferred alert time, test alerts, push registration, import, full application backup, install help, and delivery logs.

All business dates use Asia/Kolkata. Unpaid rent becomes overdue after its stored due date (default: the 5th). A vacancy beginning January 1 is **not** flagged January 16; it is flagged January 17. Rent is not automatically prorated. A turnover month may contain bills for two tenancies; adjust their amounts manually if appropriate. Open vacancy estimates use the rent captured when the vacancy began, and closed vacancies retain their days and estimate.

Workspace records refresh after successful saves and automatically every **30 seconds** while the signed-in app is visible and online. Returning to the app or reconnecting triggers a refresh too. The Rent page shows the last successful sync time; failures display a warning and keep previously loaded records while access remains verified. Older responses cannot overwrite newer refreshes, and account changes invalidate pending results. Automatic sync uses authenticated polling, so no Realtime publication or new database migration is required.

## Automatic owner alerts

The deployed web app provides `/api/cron/daily`. `vercel.json` calls it once daily at `0 4 * * *` UTC, or **09:30 IST**. The route requires `Authorization: Bearer <CRON_SECRET>`; Vercel sends this when `CRON_SECRET` is configured. Use a long random secret. The test button uses the signed-in user's Supabase bearer session, never the cron or service secret.

Set these on the server:

- `SUPABASE_SERVICE_ROLE_KEY`
- `CRON_SECRET`
- Email: `RESEND_API_KEY` and `EMAIL_FROM`, **or** SMTP credentials and `EMAIL_FROM`
- Web push: `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
- Optional Telegram: `TELEGRAM_BOT_TOKEN`

Install the optional provider adapters on a machine with registry access before using push or SMTP:

```sh
npm install web-push nodemailer
npx web-push generate-vapid-keys
```

Keep the private VAPID key on the server; the public key must also be available at client build time. Resend uses its HTTPS API directly. Configure a sender/domain authorized by the provider, or use Gmail SMTP with an app password. Enter only the owner's recipient email in Settings. Telegram requires the owner's chat ID and the owner starting the bot first.

**Settings → Enable notifications** registers the current user's device. **Send test alert** sends a generic test to the owner's enabled channels; tests are limited to one claim per channel per UTC hour. A disabled or failed channel does not block the other channels. Very long push/Telegram messages are shortened with an instruction to open the app; email retains the complete message.

The job catches up missing rent months even after downtime. It generates one combined message per channel, uses atomic unique daily claims, logs attempts, and retries a failed delivery on the next day once before returning to the normal repeat cadence. Vacancy repeats can be turned off. Stale interrupted claims become retryable after 24 hours.

`alert_time` is a saved preference, **not a hosting scheduler API**. To change delivery time, the builder must update the UTC cron expression in `vercel.json` and redeploy. The default works immediately once deployed/configured. Free host timing and service eligibility must be checked at launch; this repository does not guarantee a ₹0 production bill.

Push alerts go to all registered devices in the shared workspace, without a role filter. A provider can accept a message immediately before a process crashes. Resend's idempotency header and a stable push notification tag reduce duplicate effects, but SMTP/Telegram do not provide cross-system exactly-once delivery. Review any interrupted delivery during the pilot. Partial push failure is logged for the channel and can retry devices that already received the message.

## Deploy the web app

1. Connect the repository to Vercel as a Next.js project.
2. Add the public Supabase values and the server-only notification/cron secrets. Add `NEXT_PUBLIC_WEB_URL` as the HTTPS deployment origin for native test alerts.
3. Ensure `web-push` is installed if using web push, and `nodemailer` if using SMTP. Build with `npm run build`.
4. Deploy, sign in, configure the owner's channels, install the PWA, and use the test alert button.
5. Check notification logs, all monetary totals, and RLS tests before importing production history. Reconcile one real month beside the owner's notebook before relying on it.

No live database, messages, hosting deployment, or third-party accounts are created by this repository's build. Standard Next.js builds include the server routes. The service worker caches only the public offline page/icon; it never caches tenant records, authenticated HTML, or API responses. Offline payment saves are refused clearly.

## Android packaging

The installable web app is usable before an APK. `npm run build:mobile` successfully produces `out/` without server routes. The build script temporarily moves `src/app/api` and restores it in `finally`; do not run a dev server or a web build concurrently. If forcibly killed, restore `src/api-mobile-build` to `src/app/api` before continuing.

On a connected machine with Android Studio/JDK installed:

```sh
npm install @capacitor/core@8 @capacitor/android@8 @capacitor/push-notifications@8
npm install -D @capacitor/cli@8
npm run build:mobile
npx cap add android
npx cap sync android
npx cap open android
```

The app ID is `in.bhara.app`. Add the matching Firebase Android `google-services.json` to `android/app/` and keep it out of public submissions. The native bridge registers the signed-in user's FCM token; the web server sends FCM messages using `FIREBASE_SERVICE_ACCOUNT` (server-only JSON). The daily job stays on the web deployment. Set `NEXT_PUBLIC_WEB_URL` before building the native bundle so the test button calls the deployed API. Native API CORS allows only Capacitor's standard localhost origins and still requires a valid signed-in session.

Build/sign the release APK in Android Studio. The Android SDK, Firebase project, signing keystore, and a phone are still required; no signed APK or real-device delivery has been verified. Keep two secure copies of the signing keystore.

## Checks

```sh
npm test                 # Pure rules, CSV validation, alert scheduling, cron authorization
npm run typecheck
npm run build
npm run build:mobile
npx playwright install chromium
npm run test:e2e         # Desktop/mobile browser tests; test-only intercepted Supabase requests
npm run test:db          # Disposable PostgreSQL cluster; never touches the live project
```

Database tests need PostgreSQL binaries on PATH, or `PG_BIN=/path/to/postgresql/bin npm run test:db`. They create a temporary cluster, stub Supabase Auth, apply the actual migration, apply all migrations in order, assert RLS/mutation/financial and authentication invariants, and remove the cluster. Never apply `supabase/tests/*.sql` to the owner's Supabase project.

Verification in the implementation environment:

- **112 unit tests passed**, including authentication, profile CRUD, manual/CSV unit validation, monthly resident rent classification, turnover/late/partial/voided payments, and automatic refresh lifecycle checks.
- **TypeScript, production web build, and static mobile export passed.**
- Web build reports missing optional `web-push` / `nodemailer` adapters here. Registry DNS/network access was blocked; the core stack was installed from the machine's existing package cache.
- **Browser tests could not run:** the sandbox denied the localhost server, and a direct installed-Chrome launch also failed.
- **Postgres integration tests could not run:** the sandbox denied PostgreSQL shared-memory initialization. SQL assertions are included for the next environment, but the migration has not been applied to a live Supabase project.
- Live login, delivery, real data reconciliation, Android signing, and the owner pilot remain unverified.

## Backup and recovery

Settings → Full backup downloads a single consistent database snapshot of all application tables, including rental/payment history, settings, device subscriptions, notification logs, and audit history. Treat it as sensitive and keep it private. Auth accounts, passwords, provider secrets, and historical role grants are managed separately and are not in the export. Restoring JSON is an administrator task; there is no overwrite/restore button that could accidentally erase current rent data.

Download a backup monthly. If Supabase pauses the project, resume it in the Supabase dashboard, verify Auth and database access, then let the daily job catch up. If data must be restored, apply the schema to a separate project, import rows in foreign-key order with administrator tooling, reconcile Auth IDs, and compare totals before switching environment settings. Keep the original project and backup until reconciliation is complete.

## Reference documentation

Implementation references: [Next.js App Router](https://nextjs.org/docs/app/getting-started/installation), [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Supabase user verification](https://supabase.com/docs/reference/javascript/auth-getuser), [Capacitor push notifications](https://capacitorjs.com/docs/apis/push-notifications), [Web Push](https://www.npmjs.com/package/web-push), and [Nodemailer](https://www.npmjs.com/package/nodemailer). The supplied PRD remains the source of the product and financial rules.
