# Bhara

A phone-first rent and vacancy manager implementing **PRD: Bhara, Rent and Vacancy Manager** for Pitamatar Ashirbad, Uma Shaila Kuti, and Shristidhar Bhaban.

Next.js App Router, TypeScript, Supabase/Postgres, React Hook Form + Zod, Recharts, Tailwind, and accessible Radix/shadcn-style controls. The database starts empty. Property names are offered as form suggestions; no apartments, tenants, units, or payments are seeded.

## Application demo

[Watch the Bhara application demo (MP4)](docs/bhara-demo.mp4)

Download the recording if your browser does not play it directly.

[Personal reflection](reflection.md) — lessons learned during development.

## Supplied data

The original CSV files from the supplied Desktop folder are stored in [`data/`](data/), with their filenames and contents preserved.

| File | Contents |
| --- | --- |
| [Units.csv](data/Units.csv) | Unit details, resident counts, and base rent |
| [Tenets.csv](data/Tenets.csv) | Tenant names, contact details, and move-in dates |
| [Electricity Bill .csv](data/Electricity%20Bill%20.csv) | Electricity consumption readings; the sheet title specifies November |
| [water Bill.csv](data/water%20Bill.csv) | Water charges in rupees |

Import **Units** first, then **Tenants**, followed by the electricity and water files under **Utilities**. Review each preview before saving; select the correct utility usage month and year, and the applicable electricity rate. Adding these files to the repository does not automatically import them into the application or sync the database.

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

1. Use a dedicated Supabase project. For a new database, apply migrations `001_bhara.sql` through `011_edit_move_in_date.sql` from `supabase/migrations`, in filename order. Existing installations should apply only missing migrations. Migration 003 removes role checks; migration 004 enables standalone apartment creation; migration 005 enables authenticated tenant CSV imports and permits empty phone numbers for imported residents; migration 006 adds utility billing, the default electricity rate, and utility records in full backups; migration 007 adds tenant reminder contacts, settings, and delivery tracking. Migration 008 saves unit CSV resident counts; migration 009 enables permanent apartment deletion; migration 010 enables tenant sheet contact sync and move-ins; migration 011 enables move-in date corrections. Existing records are preserved. Previous migration files remain as installation history.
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

Standard template, matching `Units.numbers`:

```csv
Units
Apartment Name,Unit Number,Type,No. Of Residants,Base Rent
Example Apartments,101,2BHK,2,13000
,102,2BHK,2,13000
,301,3BHK,3,17000
Another Apartment,101,1BHK,1,9000
```

- In Numbers, choose **File → Export To → CSV**, then upload the exported `.csv` file. Native `.numbers` uploads are not supported. `Units` and the older `Table 1` title rows are optional. The `No. Of Residants` spelling matches the supplied file; `No. Of Residents` is also accepted. The downloadable template contains only the title and five headers.
- Apply `supabase/migrations/008_unit_resident_count.sql` before importing the five-column sheet. **Base Rent** is read from each row, and **No. Of Residants** is stored as a non-negative whole headcount, visible in Units and included in full backups. Blank counts or rents are errors; zero is accepted explicitly. Headcounts record the supplied sheet, do not create tenant identities, and do not control occupancy or automatically change on move-in/out.
- Confirm **Track vacancy from** in the preview (initially today). For existing residents, choose a date on or before their move-in dates, then use **Mark occupied** to record their details. These unit imports initially create vacant flats.
- Blank apartment cells inherit the most recent apartment in the same file; the first flat must name its apartment. The older three-column `Apartment Name,Unit Number,Type` sheet remains supported with default or individual rents entered in the preview. The five-column sheet always uses its own base rent.
- Previous detailed CSVs remain supported: `apartment_name,room_number,unit_type,monthly_rent,start_date,resident_name,phone,email`, including the older `flat_number`, `room_type`, and `allotted_rent` aliases. Detailed files use their own rent/date/resident values and require apartment names on every row. Headers can be reordered; duplicate or unknown columns are rejected. Do not include both names for the same column.
- Unit types such as `1 bhk`, `2bhk`, and `3BHK` are normalized to `1BHK`, `2BHK`, and `3BHK` in both manual entry and import. Other labels remain supported.
- An occupied row needs `resident_name` and `phone`. Email is optional.
- For a vacant unit, leave the resident fields empty and use the vacancy start date.
- For an occupied unit, use the move-in date. Rent records are created from that month through the current month. If historical rent differed, adjust those month's records against the notebook before adding payments.
- Dates are `YYYY-MM-DD`, from 2000 through today in IST. Money is a non-negative whole-rupee amount, up to ₹1,00,00,000.
- Apartment/flat pairs are case-insensitively unique. Invalid and duplicate rows are reported. Valid rows can still be imported; each row is transactional.
- Import up to 500 rows / 2 MB. Unit types and apartment grouping come from the uploaded sheet; the app does not replace them with the earlier PRD estimates.
- Do not upload tenant details, screenshots, backups, or credentials to a public repository.

The supplied unit sheet is read locally for validation and is not copied into the public template or repository fixtures. Vacancy dates and tenant details still need to be supplied before live reconciliation; base rents come from the five-column sheet.

## Available workflows

- **Delete apartment:** In Units, select the apartment and choose **Delete apartment**. Type its exact name to confirm. This permanently removes its active/inactive flats, tenancies, vacancy history, rent, payments, utilities, related reminder logs and audit snapshots in one transaction. Tenant profiles are removed only if they have no tenancy in another apartment. Other apartments, account profiles, settings and devices are kept. Download a full backup first if you need a copy. Requires `009_delete_apartment.sql`; the migration itself deletes no data. This uses the existing signed-in shared workspace permissions, just like Add apartment.

- **Rent:** one combined monthly bill per flat: **full base rent for the selected month + electricity and water for the previous month**. December therefore uses December base rent plus November utilities; January uses January base rent plus December utilities. A mid-month move-in owes the full base rent for that month, with no daily proration. The Paid/Due tabs, Home totals and cards, History charts, flat details, and monthly CSV use the same calculation. Each row shows all three charges, total, payments received, and balance due. Existing payments reduce only their own charge and are counted once. Utilities are counted once per flat even when multiple tenants have rent records in the month; those records retain their original resident names and individual payment actions. Utility-only bills and inactive flats with historical charges are included. Rent and utility payments can be recorded directly from the Rent page using their existing payment flows. Late rent receipts settle their original rent month; utility receipts settle the following rent month associated with their usage month. Existing utility months and payment records are not rewritten; the shared calculation assigns them to the correct rent month. A bill is final only after both utility entries exist, and appears in Paid only when the full balance is settled. Missing previous-month utility bills show **Not entered**, with a provisional subtotal; enter an explicit zero bill where no utility charge applies. Utility data errors hide combined totals rather than silently showing base rent as the final amount.

- **Home:** month and apartment filters, expected/collected/due totals, collection rate, grouped status cards, overdue attention list, vacancy counts, and a history chart.
- **Units:** dedicated apartment/flat management with **Add apartment**, an apartment dropdown, and a table of flat number, type, current occupancy, current resident, and rent. Empty apartments can be created before any flats. **Add unit** preselects the chosen apartment. Search and occupancy filters narrow the table; **View details** opens tenancy, vacancy, payment, and audit history. **Mark occupied** collects tenant details through the existing move-in flow, and **Mark vacant** confirms the move-out date. Occupancy is derived from current tenancy dates, independently of selected rent months or unpaid historical bills. Changes refresh immediately and through the existing automatic sync.
- **Payments:** prefilled balance, Cash/UPI/Bank, payment date, reference and note; multiple instalments; correction and void-with-reason. Repeat saves use an idempotency key. The database locks the rent record before checking its balance, preventing concurrent overpayment.
- **Tenants:** dedicated current-resident table with name, apartment, flat number, phone, join date, email, monthly rent, and flat type. It reads the same tenancies as Units: marking a flat occupied adds its resident here; marking it vacant removes the resident from this current list while retaining history. Search and apartment filters also control the CSV export. Changes refresh after saving and through the existing automatic sync.
- **Tenant CSV:** the template and export match `Tenets.numbers`: `Name,Apartment Name,Flat number,Phone number (+91),Date of Join,Email(Optional)`. In Numbers use **File → Export To → CSV**, then **Tenants → Import tenants CSV**. Optional title rows are `Tenets`, `Tenants`, or `Table 1`; headers can be reordered. Enter apartment names on every row. Import units first: the six-column sheet matches existing active flats by apartment/flat number and uses their saved rent and type. It does not create flats without financial details.
- **Tenant dates and contacts:** dates accept `YYYY-MM-DD` or `DD/MM/YYYY`. Blank dates use the preview's selected move-in date for new tenants and the existing tenancy's date for current tenants. A new move-in cannot precede the flat's vacancy start. Ten-digit phone numbers receive `+91`; explicit international country codes are also accepted. Email is optional. Blank contacts keep existing values during an update; clear them through **Edit email / phone** if needed. New tenants do not automatically opt into reminders.
- **Tenant sync:** imports mark vacant flats occupied, close the vacancy, create the tenancy and rent records, and refresh Units and Tenants together. Units shows the tenant name, phone, email, and join date. Re-importing the same current tenant updates contacts without duplicating tenants or changing rent history. A different name on an occupied flat is rejected: move out the old tenant first. Changed existing join dates and stale occupancy previews are rejected. Each failed row rolls back; results identify CSV lines. Requires `010_tenant_sheet_sync.sql`. The limit remains 500 rows / 2 MB. The recorded unit headcount is unchanged because the tenant sheet has no headcount column.
- **Tenant export and legacy imports:** exports contain the six matching contact/date columns for current filtered residents, with spreadsheet-formula escaping. They can be re-imported to update contacts. Full backups retain rental history. Older five-column `Name,Apartment Name,Flat number,Rent,Flat Type` files still use their original rules: a single chosen move-in date, blank contacts, create missing flats, and reject occupied flats or conflicting unit types.
- **Edit move-in date:** use **Tenants → Edit move-in date**, or open a flat's details (past tenancies also have an edit action in history). Review the date and rent impact before saving. Earlier months are added at the tenancy's original agreed rent; later dates remove only earlier rent months with no payment history, including no reversed-payment history. Same-month corrections keep that month's full rent. Existing rent snapshots, receipts and utility bills are preserved. Dates must not overlap another tenancy or pass the recorded move-out date. The preceding vacancy is recalculated; an earlier first move-in can extend the start of initial vacancy tracking to that date. Missing or ambiguous vacancy history requires review. Saves are transactional, reject stale date edits, and refresh Units, Tenants and Rent. Requires `011_edit_move_in_date.sql`. CSV contact updates still require the current recorded join date; use this editor to change it first.
- **Tenancies:** move in/out, immediate move-in month rent, optional deposit, preserved history. Move-out preserves that month's bill. It cannot be backdated before an already generated later rent month; reconcile that history with the builder first rather than silently removing rent/payment records.
- **Utilities:** a dedicated section with **Electricity** and **Water** tabs, billing-month selection, and apartment filtering. Both tables show apartment name, flat number, amount, and collection status. Electricity also shows **consumed kWh for that month** (not a cumulative meter reading), the saved per-unit rate, and the calculated amount. Water amounts are entered directly. Active flats without bills are marked **Not entered**, never assumed to owe zero; inactive flats retain their historical bills. There is one bill per flat, month, and utility type.
- **Electricity CSV:** in **Utilities → Electricity → Import electricity CSV**, use `Apartment Name,Flat Number,Meter Readings`, matching the supplied `Electricity Bill.csv`. An optional title such as `Electricity bill(Nov)` must match the selected utility usage month; explicitly confirm the year because the supplied title has none. Readings are consumed kWh for that month, just like manual entry. Select the applicable ₹/kWh rate and review calculated amounts before importing. The chosen rate applies to all imported rows, including unpaid bill updates; the saved default rate is unchanged. Manual **Add bill / Edit bill** remains available.
- **Water CSV:** in **Utilities → Water → Import water CSV**, use `Apartment Name,Unit Number,Water Bill(Rs)`, matching the supplied `water Bill.csv`. Select the usage month because the file has no month column. Amounts are rupees, accept up to two decimal places, and may be zero. Preview the rows and total before importing. Reimporting updates existing unpaid water bills for that month, without adding duplicate charges. Saved water bills automatically refresh Utilities and the following month's Rent totals. Manual **Add bill / Edit bill** remains available.
- **Utility import safeguards:** all flats must already exist; duplicate apartment/flat rows are all rejected rather than choosing one charge. Unknown flats, blank/invalid readings or amounts, and paid bills are reported per CSV line. New bills for inactive flats are blocked; existing unpaid historical bills may be corrected. Updates use the existing version check, so concurrent edits or payments cannot be silently overwritten. The file limit is 500 rows / 2 MB. All apartments in the file are considered, regardless of the table filter. Each saved utility bill contributes to the **following month’s** rent total. For example, import November bills under November usage, then view December in Rent: **December base rent + November electricity + November water**, minus their recorded receipts. Missing water/electricity entries remain incomplete; importing a charge does not record its payment. This reuses migration 006's bill functions and needs no additional migration.
- **Electricity rate:** no rate is invented or seeded. Use **Utilities → Electricity → Set default rate** with the confirmed applicable ₹/kWh, then enter consumption using **Add bill** for each flat. The rate is editable per bill and stored with it. Changing the default does not rewrite existing bills. Calculation is `round(consumed kWh × ₹/kWh, 2)` and is recomputed in PostgreSQL; inputs accept two decimal places. This is a per-unit collection calculator, not an automatic provider slab/tax/fixed-charge engine.
- **Utility collections:** recorded bills contribute to Billed/Collected/Due totals for the selected utility usage month, type, and apartment. The utility screen defaults to the month before the selected rent month. A note identifies the following rent month in which those charges are collected. **Record payment** records the full amount with date, mode, and optional note. Partial utility payments are not supported. **Reverse payment** requires a reason; payment and bill corrections remain in the audit history (also shown under the flat's Change history). Paid bills must be reversed before editing, and stale edits are rejected. Utility receipts remain separate records, and their charges and collected amounts are included once in the following month’s combined bill and totals, regardless of when payment was received. Bills auto-refresh every 30 seconds while online and after changes. Missing utility setup preserves access to the rental workspace and clearly marks combined totals unavailable. No migration beyond `006_utility_bills.sql` is needed for combined billing.
- **Rent changes:** apply from next month. Existing monthly snapshots stay unchanged. An individual month's amount can be adjusted, but cannot be reduced below recorded payments.
- **History:** months with rent or utility bills, 6/12/all-month chart, combined monthly CSV (one row per flat with the three charge components and completion status), and a separate base-rent receipt CSV. CSV exports neutralize spreadsheet formulas. Owner overdue alerts use the same combined monthly balances and label the base-rent and utility months. The export includes a Utility usage month column.
- **Settings:** notification channels, repeat gaps, due day, preferred alert time, test alerts, push registration, import, full application backup, install help, and delivery logs.

All business dates use Asia/Kolkata. The combined monthly bill becomes overdue after the 5th of its base-rent month. Stored base-rent due dates remain available on their original records. A vacancy beginning January 1 is **not** flagged January 16; it is flagged January 17. Mid-month move-ins owe a full month of base rent. A turnover month can contain full rent records for two tenancies; utilities are still counted once per flat. Open vacancy estimates use the rent captured when the vacancy began, and closed vacancies retain their days and estimate.

Workspace records refresh after successful saves and automatically every **30 seconds** while the signed-in app is visible and online. Returning to the app or reconnecting triggers a refresh too. The Rent page shows the last successful sync time; failures display a warning and keep previously loaded records while access remains verified. Older responses cannot overwrite newer refreshes, and account changes invalidate pending results. Automatic sync uses authenticated polling, so no Realtime publication or new database migration is required.

## Dashboard tenant payment analysis

**Home → Tenant payment analysis** starts with the overdue total, the number of tenants with overdue bills, and the number whose bill details need checking. Each card shows one tenant in one flat, their balance due, and a plain-language status. Search and the **Show** filter update both the cards and the summary; tenants who appear in multiple flats count once in each summary count. Former tenants and inactive flats remain included.

Open **Monthly bills** on a tenant's card to see each month's total bill, amount paid, balance, and remaining rent/electricity/water amounts. Details are collapsed by default. **View flat details** opens the existing flat record. Ten-entry pagination keeps the tenant list and monthly history manageable.

**Follow up** means at least two consecutive overdue calendar months still have a combined balance for the same tenant and flat. A bill becomes overdue after the 5th of its rent month and includes the previous month's utilities. Partial balances count. Any remaining consecutive pair through the selected month qualifies, even when a later month is paid. Settling either month clears that pair; missing months break the run.

Missing utilities, failed loads, and shared bills are marked for checking. They are excluded from confirmed totals, with no guessed amounts or transfer of a previous tenant's debt. A card with incomplete bills labels its remaining total **Known balance due**; if none are complete, it shows **Needs checking**. Explicit zero utility bills count as complete. Balances reflect all saved payments, rather than an on-time payment score or a snapshot of payments as of the selected month. The analysis is read-only and does not send notices or change records.

## Developer payment checkout (no gateway account required)

Open **Settings → Developer payments → Open sample checkout**, or visit `/pay`, to try a fictional bill without logging in or configuring credentials. By default, the page displays a QR that opens the same checkout in a phone browser, plus simulated success and failure buttons. The internal mock gateway uses one fixed recipient: **Bhara Demo Owner** (`bhara_demo_owner`). To use an actual Razorpay sandbox checkout instead, configure the Test keys below.

To include tenant-specific test links in manually sent, automatic, and scheduled **tenant emails**, set these server environment variables in `.env.local` or Vercel and restart/redeploy:

```dotenv
DEMO_PAYMENTS_ENABLED=true
DEMO_PAYMENT_SECRET=<a-random-secret-of-at-least-32-characters>
DEMO_PAYMENT_BASE_URL=https://bhara-phi.vercel.app
```

Generate a secret with `openssl rand -hex 32`; keep it server-side. Use `https://bhara.swapnanil.in` instead after that domain is connected, or `http://localhost:3000` for local development. A localhost QR only works on the same computer; use a reachable HTTPS deployment for testing with a phone. Existing Supabase server credentials are needed for tenant bills, but the sample checkout does not use the database. No new database migration is needed.

On **Rent**, choose **Preview test payment → Open test checkout** to check a tenant's bill without sending an email. The owner must be signed in to create this link. Tenants only need the link: no Bhara registration. Emails label it **DEVELOPER TEST ONLY**, and all links expire within seven days. Amounts are loaded again from the server; paid, incomplete, ambiguous, or reassigned bills are refused. Tokens stay in the URL fragment and are sent to the API in a POST body. Anyone holding a valid link can view that bill's flat and amounts, so treat the link as private. Rotating the secret or disabling `DEMO_PAYMENTS_ENABLED` revokes tenant links.

Every manual, automatic, and scheduled tenant payment email displays a **Pay bill (test)** button in its HTML version, with the signed checkout URL behind the button rather than printed in the message. Both Resend and SMTP receive the same HTML and a plain-text fallback containing the link for clients that cannot display HTML. Already-sent emails are unchanged.

**No real money is transferred.** The QR opens the mock checkout; it is not a bank/UPI QR. Simulations never modify rent, utility, payment, or danger-zone records. Test receipts are deterministic, not stored, and the preview resets on reload. Do not use this as proof of payment. Live collection later requires an approved gateway account with the owner's settlement account, authenticated payment confirmations, and a durable payment ledger; adding real credentials alone does not enable it.

### Razorpay Test checkout

In the Razorpay dashboard, select **Test mode**, open **Account & Settings → Website and API keys**, and generate a Test key pair. Save the secret directly into `.env.local` or Vercel's server environment variables; do not commit it or paste it into chat:

```dotenv
RAZORPAY_TEST_KEY_ID=rzp_test_your_key_id
RAZORPAY_TEST_KEY_SECRET=your_test_key_secret
```

Restart the local server or redeploy after setting both values. `/pay` then shows **Pay with Razorpay Test** instead of the mock buttons. Existing signed tenant links also use Razorpay Test mode. The sample bill needs no database access; tenant links still require the `DEMO_PAYMENT_*` settings above. Leave both Razorpay variables blank to retain the mock. Incomplete credentials and all Live keys are rejected.

Orders are created server-side in INR from the current bill balance. Each order is bound to the bill link, amount, and a 30-minute expiry with a server signature. The server verifies Razorpay's checkout signature and fetches the payment to check its order, amount, currency, capture status, and refunded amount. An authorized payment is shown as **capture pending**, not successful; **Check test payment status** retries verification without creating another payment. Only a captured, unrefunded payment shows success. Use Razorpay's [test payment details](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) in checkout.

With Razorpay configured, scanning the QR opens Razorpay Test checkout automatically after validating the bill. The QR uses `/pay?checkout=razorpay` with the signed bill token in the URL fragment. Checkout opens once per page load; cancelling or a failed attempt leaves the payment button available for an explicit retry. Ordinary email links still show the bill before payment. Without Test keys, the QR continues to open the mock checkout.

These are sandbox transactions only. They appear in Razorpay's Test dashboard but never settle rent, change utility records, or send receipts from Bhara. Scan the QR with your phone camera; it is not a UPI payment QR. Bhara does not persist sandbox receipts or configure webhooks, and reload resets the preview. Do not enable Live collections by changing keys: that requires a durable payment ledger, idempotent webhook reconciliation, and an explicit production rollout.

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

## Owner-scheduled overdue emails

In **Settings → Schedule overdue emails**, choose a billing month, date, and time in **IST (Asia/Kolkata)**. This creates a one-time batch for currently unpaid, complete bills whose tenants have email reminders enabled. It does not send immediately. Schedules persist when the browser is closed; pending batches can be cancelled. Results show Submitted, Failed, Skipped, or Cancelled, with ten entries per page.

Before each submission the worker reloads the bill, payments, tenant, and email preference. Paid bills, missing utilities, changed recipients, and disabled email recipients are skipped. The selected billing month remains fixed even across month boundaries. The database prevents concurrent claims and overlapping pending schedules for the same flat/month. Failed or interrupted submissions are **not automatically retried**, since SMTP may have accepted the message; check Sent/provider activity before creating another schedule. "Submitted" confirms provider acceptance, not inbox arrival. A payment recorded after the final balance check can still race with submission.

Pending or in-progress schedules take priority over daily automatic email reminders for the same bill. After a successful scheduled submission, existing reminder history suppresses the daily email according to its normal repeat rules. WhatsApp reminders and owner alerts keep their own schedules. The global automatic reminder switch is not required for these explicitly scheduled emails, but each recipient must have email reminders enabled. Disable daily automatic tenant reminders if the one-time schedule should be the only reminder.

### One-time production setup

1. Apply `supabase/migrations/012_scheduled_tenant_emails.sql` after migrations 001–011. Existing records are retained; schedules are included in full backups and removed when their flats/tenants are deleted.
2. Deploy the app with the existing server-side `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, and SMTP/Resend email settings. Use a long random `CRON_SECRET` (at least 16 characters).
3. In **Supabase Vault**, create `bhara_web_url` with `https://bhara-phi.vercel.app` (no trailing slash), and `bhara_cron_secret` with the exact deployed `CRON_SECRET`. Never place the service-role key or cron secret in browser-visible variables or source files.
4. Run `supabase/setup/scheduled-emails.sql` in the production SQL Editor. It installs/enables `pg_cron` and `pg_net` and registers one authenticated request per minute to `/api/cron/scheduled-emails`. Rerunning updates the same named cron job. This setup works alongside Vercel's existing daily cron; no minute-level entry is added to `vercel.json` because Vercel Hobby disallows it.
5. Wait a minute, then **Refresh schedules**. Scheduling is enabled only when the server's last scheduler check is within three minutes. Saving also verifies this on the database, so an offline dispatcher cannot silently accept new schedules. If disconnected, check Supabase Cron run history, `net._http_response`, Vercel function logs, Vault URL/secret values, and deployment protection.

The selected time is the earliest submission time. Dispatch happens on the next available minute tick; provider latency, outages, and larger batches can delay completion. Three workers process emails within the function budget and remaining pending jobs resume on later ticks. When service resumes after an outage, pending schedules are processed after their selected time. This uses Supabase Cron/HTTP requests and Vercel function invocations, subject to each provider's usage limits. See [Supabase scheduling](https://supabase.com/docs/guides/functions/schedule-functions) and [Vercel cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing).

To stop the dispatcher, run `select cron.unschedule('bhara-scheduled-emails');` in Supabase. Cancel pending batches first if they should not run when the dispatcher resumes. Cancellation cannot recall an email already claimed for submission.

## Automatic tenant bill reminders

**Manual email alerts:** Open **Rent → Due**, select the billing month, and choose **Send email alert** on an unpaid flat. This works independently of the automatic reminder switches, including before the 5th. The server reloads the saved tenant email, full selected-month base rent, previous-month electricity/water, and recorded payments before sending the outstanding balance. Fully paid bills have no alert button. Missing utility entries, missing email, or multiple billed tenants block sending until resolved. An unchanged bill/email can be submitted once per day; changed charges or payments allow a fresh alert. Results appear beside the button and in **Settings → Delivery log**. “Submitted” means accepted by the mail provider, not confirmed inbox delivery. For a failed or interrupted submission, check the sender’s Sent folder before retrying. Uses the existing SMTP/Resend settings and migration 007; no additional migration is required.

For a **personal Gmail sender**, the existing SMTP adapter can send from your Gmail address without a custom domain. Turn on Google 2-Step Verification and generate an [App Password](https://support.google.com/accounts/answer/185833) for Bhara if your account supports that option. Install `nodemailer` with `npm install nodemailer --save-optional` on a machine with registry access, then set these server environment values:

```env
RESEND_API_KEY=
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=your-address@gmail.com
SMTP_PASSWORD=your-google-app-password
EMAIL_FROM="Bhara <your-address@gmail.com>"
```

Replace the placeholders with your own values; enter the App Password without its display spaces, never your normal Google password. Keep `RESEND_API_KEY` empty because a nonempty key takes precedence over SMTP. Google's [SMTP documentation](https://developers.google.com/workspace/gmail/imap/imap-smtp) specifies port 465 for implicit TLS. Use the same sender address in `SMTP_USER` and `EMAIL_FROM`, restart the server after editing `.env.local`, and apply the same values to the deployment. Personal Gmail has sending limits shared with your normal mailbox use. Outlook and other providers may require different authentication; these Gmail values do not apply to them.

First configure the owner's email channel in Settings and use **Send test alert** to check delivery to your own inbox. Then enable each resident's email channel and the global tenant reminder switch. Provider settings belong in the application server environment; changing Supabase Auth SMTP does not configure rental reminders.

Email failures now show a safe reason beside the manual alert and in **Settings → Delivery log**: missing server settings, SMTP authentication (`EAUTH`), DNS/connection/TLS failures, timeouts, rejected sender/recipient, or a Resend HTTP status. Provider response bodies and credentials are never included. A Resend error means `RESEND_API_KEY` selected Resend instead of Gmail SMTP. Apply configuration changes to the deployed environment and redeploy; local `.env.local` is not uploaded by a Git push. Historical generic errors are unchanged. Before retrying a failed submission, check the sender's Sent folder or provider activity because a timeout can occur after acceptance.

The **current month's full base rent + the previous month's electricity and water** is due on the **5th of the current month**. The daily job first sends overdue notices on the **6th at 09:30 IST** by default. For example, December's bill includes December base rent and November utilities, is due December 5, and becomes eligible for reminders December 6. Each message identifies both the base-rent and utility usage periods, all three charges, payments and balance. Fully paid bills are excluded. Owner alerts use the same monthly balances, including unpaid utilities after base rent is paid.

To activate:

1. Apply `supabase/migrations/007_tenant_reminders.sql` in the Supabase SQL editor after migrations 001–006.
2. Configure application email using `RESEND_API_KEY` and `EMAIL_FROM`, or the SMTP variables in `.env.example` (SMTP needs `nodemailer`). This is separate from Supabase Auth email configuration. Use an authorized sender address/domain.
3. Configure **Meta WhatsApp Cloud API** with a business sender and an approved text template. Set the server-only variables `WHATSAPP_API_VERSION`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_RENT_TEMPLATE`, and `WHATSAPP_TEMPLATE_LANGUAGE`; `.env.example` lists them. The phone number ID is Meta's sender ID, not the recipient phone number. Use a production token authorized for that sender. This adapter uses Meta directly; Twilio credentials will not work.
4. Under **Tenants → Edit email / phone**, enter each resident's email and WhatsApp number including country code, such as `+919876543210`, and enable their channels. Enable WhatsApp only for residents who have agreed to receive those reminders. CSV imports leave contact details and channels unset. Contacts are editable without changing occupancy; historical bill recipients can also be edited from the Settings preview.
5. Complete the previous month's electricity and water entries, including explicit zero bills when there is no charge. Under **Settings → Tenant bill reminders**, review the message previews, enable automatic reminders, and save. Global and per-resident switches default to off.
6. Set these same secrets on the deployed web server, including `SUPABASE_SERVICE_ROLE_KEY` and `CRON_SECRET`, and deploy with the existing `vercel.json` schedule. Updating `.env.local`, running the local app, or installing the static Android export does not create a scheduled server job. Other hosts must schedule an authenticated GET to `/api/cron/daily` with `Authorization: Bearer <CRON_SECRET>`.

Follow Meta's [WhatsApp use-case setup guide](https://developers.facebook.com/documentation/development/create-an-app/whatsapp-use-case#api-setup) in your signed-in app dashboard: **Use cases → WhatsApp → Customize → API Setup**. Add and verify your production sending number and business profile, then add a payment method for business-initiated messages. Copy that sender's **Phone number ID** into `WHATSAPP_PHONE_NUMBER_ID`; the visible phone number and account ID are different values. API Setup generates short-lived testing tokens. For scheduled reminders, use **Configuration → Permanent token** to follow the system-user setup and put its token in `WHATSAPP_ACCESS_TOKEN`; renew it according to the expiration Meta assigns. The WhatsApp use case includes `public_profile`, `whatsapp_business_management`, and `whatsapp_business_messaging`; the app does not need optional marketing permissions or programmatic business-portfolio access for sending rent reminders. Account verification, billing and token generation require access to your Meta account; a documentation link does not provide that access.

Create the template through **Quickstart → Message Template**, using the body below. Keep `WHATSAPP_TEMPLATE_LANGUAGE` equal to its approved language code: `en` for English, or `en_US` for English (US). Do not replace it with Meta's sample `hello_world` template: this app sends eleven bill variables. After configuring the values, restart the local server or update deployment environment variables and redeploy. Webhook setup is separate; this integration submits outgoing reminders and does not receive incoming messages or delivery-status callbacks.

Create a WhatsApp utility template with **11 positional body variables**, matching this text and order (choose the same approved template name and language in the environment):

```text
Hello {{1}},
Your bill for {{2}}, Flat {{3}}, for {{4}} was due on {{5}}.

Base rent: {{6}}
Electricity: {{7}}
Water: {{8}}
Total bill: {{9}}
Payments received: {{10}}
Outstanding balance: {{11}}

Please arrange payment of the outstanding balance. If you have already paid, contact the owner so the records can be updated.
Bhara
```

The parameters are resident name, apartment, flat, billing periods (for example `December 2026 (base rent); November 2026 (electricity and water)`), due date, base rent, electricity, water, total bill, payments received, and outstanding balance. Supply representative sample values when submitting the template for approval. See Meta's [official template request example](https://www.postman.com/meta/whatsapp-business-platform/request/o65u5m5/send-message-template-text) for the API format used by this integration.

By default, each enabled channel sends once per flat/resident/billing month after the deadline. **Repeat every 3 days while unpaid** is optional. Failed channels retry on later daily runs without resending successful channels in once-only mode. Eligibility is recalculated from recorded payments each run. Claims prevent concurrent and same-day duplicates; interrupted claims become retryable after 24 hours. Only the current base-rent month is considered: missed or failed notices are caught up during that month, not indefinitely across later months. Incomplete previous-month utility bills, missing billed tenants, or multiple tenants sharing a flat's monthly bill are flagged for review instead of sending an uncertain total.

The job limits tenant delivery work to about 30 seconds, with up to three concurrent submissions and a 15-second HTTP timeout. Remaining jobs are reported as `tenants.pending` and picked up at the next run. For larger portfolios or slow providers, configure a more frequent scheduler on a host that supports it; the same-day claim still prevents duplicate notices. Review pending/failed counts and provider limits during rollout.

Settings delivery history shows **Submitted** after provider acceptance, plus the flat/month; provider message IDs are saved in the notification log. This is not proof of inbox delivery or WhatsApp delivery/read status: provider webhooks are not implemented. A provider timeout or crash after acceptance can still cause a retry duplicate, especially with WhatsApp or SMTP; cross-provider exactly-once delivery is not guaranteed. **Send test alert contacts the owner only**, never residents. No live tenant messages or migrations are run by a build.

## Deploy the web app

1. Connect the repository to Vercel as a Next.js project.
2. Add the public Supabase values and the server-only notification/cron secrets. Add `NEXT_PUBLIC_WEB_URL` as the HTTPS deployment origin for native test alerts.
3. Ensure `web-push` is installed if using web push, and `nodemailer` if using SMTP. Build with `npm run build`.
4. Deploy, sign in, configure the owner's channels, install the PWA, and use the test alert button.
5. Check notification logs, all monetary totals, and RLS tests before importing production history. Reconcile one real month beside the owner's notebook before relying on it.

No live database, messages, hosting deployment, or third-party accounts are created by this repository's build. Standard Next.js builds include the server routes. The service worker caches only the public offline page/icon; it never caches tenant records, authenticated HTML, or API responses. Offline payment saves are refused clearly.

## Install on iPhone, iPad, or Android

Bhara can be installed as a home-screen web app on both iOS/iPadOS and Android. **APK files are Android-only**; there is no iOS APK download.

- **iPhone / iPad:** Open the deployed Bhara URL in Safari, tap **Share → Add to Home Screen**, enable **Open as Web App** if shown, then tap **Add**. Launch Bhara from its home-screen icon and sign in. If the action is missing, use **Edit Actions** in the Share menu. See [Apple’s installation instructions](https://support.apple.com/en-az/guide/iphone/iphea86e5236/26/ios/26).
- **Android:** Open the deployed URL in Chrome and use the browser menu’s **Install app** or **Add to Home screen** action.

The same steps appear in **Settings → Install Bhara**. iOS home-screen mode and the Apple touch icon are declared in the page metadata. Records require an internet connection; offline mode shows a connection message rather than cached tenant data. Email schedules continue running on the server when the installed app is closed.

A native iOS release through TestFlight or the App Store requires a separate Xcode project and Apple signing/distribution setup; this repository does not provide a signed iOS installer.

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

- **171 unit tests passed**, including tenant reminder due-date boundaries, exact bill breakdowns, recipient selection, concurrent deduplication, channel retries, owner-test isolation, mocked provider requests, authentication, profile CRUD, apartment/occupancy management, combined bills, utility calculations, and CSV imports. The supplied local unit sheet was separately validated: all 17 rows across 3 apartments parsed successfully; no records were written to Supabase.
- **TypeScript, production web build, and static mobile export passed.**
- Web build reports missing optional `web-push` / `nodemailer` adapters here. Registry DNS/network access was blocked; the core stack was installed from the machine's existing package cache.
- **Browser tests could not run:** the sandbox denied the localhost server, and a direct installed-Chrome launch also failed.
- **Postgres integration tests could not run:** the sandbox denied PostgreSQL shared-memory initialization. SQL assertions are included for the next environment, but the migration has not been applied to a live Supabase project.
- Live login, delivery, real data reconciliation, Android signing, and the owner pilot remain unverified.

## Backup and recovery

Settings → Full backup downloads a single consistent database snapshot of all application tables, including rental/payment history, utility bills and collections, settings, device subscriptions, notification logs, and audit history. Treat it as sensitive and keep it private. Auth accounts, passwords, provider secrets, and historical role grants are managed separately and are not in the export. Restoring JSON is an administrator task; there is no overwrite/restore button that could accidentally erase current rent data.

Download a backup monthly. If Supabase pauses the project, resume it in the Supabase dashboard, verify Auth and database access, then let the daily job catch up. If data must be restored, apply the schema to a separate project, import rows in foreign-key order with administrator tooling, reconcile Auth IDs, and compare totals before switching environment settings. Keep the original project and backup until reconciliation is complete.

## Reference documentation

Implementation references: [Next.js App Router](https://nextjs.org/docs/app/getting-started/installation), [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Supabase user verification](https://supabase.com/docs/reference/javascript/auth-getuser), [Capacitor push notifications](https://capacitorjs.com/docs/apis/push-notifications), [Web Push](https://www.npmjs.com/package/web-push), and [Nodemailer](https://www.npmjs.com/package/nodemailer). The supplied PRD remains the source of the product and financial rules.
