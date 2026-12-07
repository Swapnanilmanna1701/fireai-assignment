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

Open **http://127.0.0.1:3000**. Without Supabase settings, this displays the empty workspace and setup guidance; it cannot save records. With Supabase configured, the welcome screen offers **Sign in** and **Sign up**. Registration creates an Auth account; rental records remain inaccessible until an owner grants a workspace role.

Keep `.env.example` as a blank template: it is tracked by Git and Next.js does not load it. Put credentials in the ignored `.env.local` instead. If `.env.local` already exists, edit it rather than copying the template over it.

The main app is `src/components/bhara-app.tsx`. Authentication/RBAC live in `src/lib/auth.ts`, `src/lib/use-workspace-auth.ts`, `src/lib/server-auth.ts`, and `src/lib/rbac.ts`. Shared interface copy is in `src/lib/copy.ts`; pure money/date rules are in `src/lib/rules.ts`; the database migration is in `supabase/migrations/001_bhara.sql`.

## Connect Supabase

1. Create a **dedicated** Supabase project. Apply `supabase/migrations/001_bhara.sql`, then `supabase/migrations/002_auth_rbac.sql`, through the SQL editor or Supabase migration tooling. Both are transactional and intended to be applied once. For an existing installation, apply only the new `002_auth_rbac.sql` migration before deploying the updated app.
2. Enable email/password authentication and **Allow new users to sign up** in Supabase Auth settings. Keep email confirmation enabled. Configure **Authentication → URL Configuration → Site URL** to the app's origin (`http://127.0.0.1:3000` locally, the HTTPS deployment URL in production). Confirmation emails use that URL. Configure Supabase Auth SMTP for delivery to real users; the application's notification SMTP variables do not configure Supabase Auth email. Register the first owner using **Sign up**, confirm their email, and find their user ID in Supabase Authentication. An account created in the dashboard also works.
3. In the SQL editor, add the actual Auth user IDs to the allowlist:

   ```sql
   insert into public.app_users (user_id, role)
   values ('OWNER_AUTH_USER_UUID', 'owner');

   -- Optional builder access:
   insert into public.app_users (user_id, role)
   values ('BUILDER_AUTH_USER_UUID', 'admin');
   ```

4. Fill `.env.local` with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (preferred), or `NEXT_PUBLIC_SUPABASE_ANON_KEY` for a legacy anon JWT. Restart the development server after changing public environment values.
5. Sign in and import the owner's real rent sheet or add units manually.

Every table has Row Level Security. Signed-in accounts outside `app_users` cannot read records or invoke mutations. Browser writes go through narrowly scoped Postgres functions that check membership, validate values, and audit changes. Clients cannot directly update or delete payment rows. The service role key belongs only on the server.

After bootstrapping the first owner through SQL, use **Settings → Account access** to grant a registered Supabase Auth user the `owner` or `admin` role, or remove their workspace access. Users can register themselves but cannot select or grant a role. Access changes are audited and serialized; the last owner cannot be removed or demoted through the app. Revoked membership is checked on database requests even when the user's existing JWT has not expired.

### Authentication and roles

Sign-up validates the email, an eight-character minimum password, and matching password confirmation. Sign-in accepts existing passwords without imposing the sign-up minimum. Both forms prevent repeated submissions while a request is pending and show errors for invalid credentials, unconfirmed email, disabled registration, weak passwords, existing accounts, email delivery restrictions, rate limits, offline/network failures, and unavailable Auth services. Unexpected provider errors use a safe generic message. **Resend confirmation email** works from either form. Confirmation links restore a session; the same identity and role checks still run before records are shown. Expired links show instructions to request a new email. Signup responses that hide whether an email already exists receive the same confirmation guidance.

If email confirmation is disabled in Supabase, registration can immediately create a session, but an account without an assigned role still sees **Workspace access required**. For confirmation on another device, follow the emailed link on the web deployment, then sign in on the original device. See [Supabase email/password authentication](https://supabase.com/docs/guides/auth/passwords) and [Auth error codes](https://supabase.com/docs/guides/auth/debugging/error-codes).

Supabase Auth handles email/password login, issues per-user JWTs, and refreshes the phone's session. The client verifies identity with `getUser()` before displaying records and reads the current role through `current_app_role()`. The alert API independently verifies the bearer token and reads the role before executing privileged work. User-editable metadata, cached UI state, and JWT role labels do not grant application permissions. The browser checks access again on foreground/reconnection and every minute while visible; background rechecks preserve an in-progress form unless access is lost.

| Capability | Owner | Administrator |
| --- | --- | --- |
| View and manage units, tenancies, rent, and payments | Yes | Yes |
| Import units and export rental/payment CSVs | Yes | Yes |
| Read settings, audit history, and delivery logs | Yes | Yes |
| Change settings or notification destinations | Yes | No |
| Register push devices or send test alerts | Yes | No |
| Download the complete backup, including device/access data | Yes | No |
| Grant, change, or revoke workspace access | Yes | No |

These checks are enforced in Postgres RPCs/RLS as well as the interface. Anonymous users, signed-in users without membership, and unknown roles are denied. The cron job retains its separate server-only service credentials; an ordinary user token cannot authorize the cron endpoint. There is one shared rental workspace, not a separate portfolio for each account.

**What belongs in `.env.local`:** project URL, a browser-safe Supabase publishable key or legacy `anon` JWT, and the server-only `SUPABASE_SERVICE_ROLE_KEY` for scheduled jobs. Do not place an issued user's access token or a JWT signing secret in `NEXT_PUBLIC_*`. The build rejects known non-public key types in those public key variables. Supabase verifies user JWT signatures/expiry; this app does not need a custom `JWT_SECRET` or issue its own competing tokens. A separate custom JWT provider requires an explicit integration and is not enabled by supplying a secret in the environment.

Removing membership immediately blocks subsequent database/API operations. Already downloaded data cannot be recalled; the app clears its displayed data when the next verification detects removal. Sign-out clears the current device's application session. For a compromised account, revoke its workspace membership and Auth sessions in Supabase.

## Enter the real records

Use **Settings → Import CSV**, or **Import rent sheet** on the empty dashboard. Download the blank template there, or use `public/rent_units.csv`.

Required columns:

```csv
apartment_name,flat_number,resident_name,phone,email,room_type,allotted_rent,start_date
```

- `apartment_name`, `flat_number`, `room_type`, `allotted_rent`, and `start_date` must be present.
- An occupied row needs `resident_name` and `phone`. Email is optional.
- For a vacant unit, leave the resident fields empty and use the vacancy start date.
- For an occupied unit, use the move-in date. Rent records are created from that month through the current month. If historical rent differed, adjust those month's records against the notebook before adding payments.
- Dates are `YYYY-MM-DD`, from 2000 through today in IST. Money is a non-negative whole-rupee amount, up to ₹1,00,00,000.
- Apartment/flat pairs are case-insensitively unique. Invalid and duplicate rows are reported. Valid rows can still be imported; each row is transactional.
- Import up to 500 rows / 2 MB. The intended setup is **17 units: 9 3BHK and 8 smaller units**. The split between buildings and the smaller unit's label must come from the owner.
- Do not upload tenant details, screenshots, backups, or credentials to a public repository.

No notebook, CSV, owner email, unit rents, or Supabase project was supplied with the PRD. Those are still required for live setup and reconciliation.

## Available workflows

- **Home:** month and apartment filters, expected/collected/due totals, collection rate, grouped status cards, overdue attention list, vacancy counts, and a history chart.
- **Units:** apartment/status/search filters; resident, tenancy, vacancy, payment, and audit histories; tap-to-call and manual WhatsApp links.
- **Payments:** prefilled balance, Cash/UPI/Bank, payment date, reference and note; multiple instalments; correction and void-with-reason. Repeat saves use an idempotency key. The database locks the rent record before checking its balance, preventing concurrent overpayment.
- **Tenancies:** move in/out, immediate move-in month rent, optional deposit, preserved history. Move-out preserves that month's bill. It cannot be backdated before an already generated later rent month; reconcile that history with the builder first rather than silently removing rent/payment records.
- **Rent changes:** apply from next month. Existing monthly snapshots stay unchanged. An individual month's amount can be adjusted, but cannot be reduced below recorded payments.
- **History:** recorded months only, 6/12/all-month chart, month CSV and full payment-history CSV. CSV exports neutralize spreadsheet formulas.
- **Settings:** notification channels, repeat gaps, due day, preferred alert time, test alerts, push registration, import, full application backup, install help, and delivery logs.

All business dates use Asia/Kolkata. Unpaid rent becomes overdue after its stored due date (default: the 5th). A vacancy beginning January 1 is **not** flagged January 16; it is flagged January 17. Rent is not automatically prorated. A turnover month may contain bills for two tenancies; adjust their amounts manually if appropriate. Open vacancy estimates use the rent captured when the vacancy began, and closed vacancies retain their days and estimate.

## Automatic owner alerts

The deployed web app provides `/api/cron/daily`. `vercel.json` calls it once daily at `0 4 * * *` UTC, or **09:30 IST**. The route requires `Authorization: Bearer <CRON_SECRET>`; Vercel sends this when `CRON_SECRET` is configured. Use a long random secret. The owner's test button uses their Supabase bearer session, never the cron or service secret.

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

**Settings → Enable notifications** registers the current owner's device. **Send test alert** sends a generic test to the owner's enabled channels; tests are limited to one claim per channel per UTC hour. A disabled or failed channel does not block the other channels. Very long push/Telegram messages are shortened with an instruction to open the app; email retains the complete message.

The job catches up missing rent months even after downtime. It generates one combined message per channel, uses atomic unique daily claims, logs attempts, and retries a failed delivery on the next day once before returning to the normal repeat cadence. Vacancy repeats can be turned off. Stale interrupted claims become retryable after 24 hours.

`alert_time` is a saved preference, **not a hosting scheduler API**. To change delivery time, the builder must update the UTC cron expression in `vercel.json` and redeploy. The default works immediately once deployed/configured. Free host timing and service eligibility must be checked at launch; this repository does not guarantee a ₹0 production bill.

A provider can accept a message immediately before a process crashes. Resend's idempotency header and a stable push notification tag reduce duplicate effects, but SMTP/Telegram do not provide cross-system exactly-once delivery. Review any interrupted delivery during the pilot. Partial push failure is logged for the channel and can retry devices that already received the message.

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

The app ID is `in.bhara.app`. Add the matching Firebase Android `google-services.json` to `android/app/` and keep it out of public submissions. The native bridge registers the owner's FCM token; the web server sends FCM messages using `FIREBASE_SERVICE_ACCOUNT` (server-only JSON). The daily job stays on the web deployment. Set `NEXT_PUBLIC_WEB_URL` before building the native bundle so the test button calls the deployed API. Native API CORS allows only Capacitor's standard localhost origins and still requires a valid member session.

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

Database tests need PostgreSQL binaries on PATH, or `PG_BIN=/path/to/postgresql/bin npm run test:db`. They create a temporary cluster, stub Supabase Auth, apply the actual migration, apply all migrations in order, assert RLS/mutation/financial and role invariants, and remove the cluster. Never apply `supabase/tests/*.sql` to the owner's Supabase project.

Verification in the implementation environment:

- **77 unit tests passed**, including registration validation, confirmation/resend outcomes, authentication error handling, token rejection, current-role lookup, privilege escalation attempts, owner-only API permissions, and public-key configuration checks.
- **TypeScript, production web build, and static mobile export passed.**
- Web build reports missing optional `web-push` / `nodemailer` adapters here. Registry DNS/network access was blocked; the core stack was installed from the machine's existing package cache.
- **Browser tests could not run:** the sandbox denied the localhost server, and a direct installed-Chrome launch also failed.
- **Postgres integration tests could not run:** the sandbox denied PostgreSQL shared-memory initialization. SQL assertions are included for the next environment, but the migration has not been applied to a live Supabase project.
- Live login, delivery, real data reconciliation, Android signing, and the owner pilot remain unverified.

## Backup and recovery

Settings → Full backup downloads a single consistent database snapshot of all application tables, including rental/payment history, settings, device subscriptions, notification/audit logs, and the account allowlist. Treat it as sensitive and keep it private. Auth passwords and provider secrets are managed separately and are not in the export. Authentication identities must be recreated/reconciled before restoring an allowlist in another project. Restoring JSON is an administrator task; there is no overwrite/restore button that could accidentally erase current rent data.

Download a backup monthly. If Supabase pauses the project, resume it in the Supabase dashboard, verify Auth and database access, then let the daily job catch up. If data must be restored, apply the schema to a separate project, import rows in foreign-key order with administrator tooling, reconcile Auth IDs, and compare totals before switching environment settings. Keep the original project and backup until reconciliation is complete.

## Reference documentation

Implementation references: [Next.js App Router](https://nextjs.org/docs/app/getting-started/installation), [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Supabase user verification](https://supabase.com/docs/reference/javascript/auth-getuser), [Capacitor push notifications](https://capacitorjs.com/docs/apis/push-notifications), [Web Push](https://www.npmjs.com/package/web-push), and [Nodemailer](https://www.npmjs.com/package/nodemailer). The supplied PRD remains the source of the product and financial rules.
