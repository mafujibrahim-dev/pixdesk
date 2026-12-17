# PixDesk

Private freelance business OS for one user: clients and pipeline, projects and tasks, invoices,
payments with fee and FX breakdown to BDT, and analytics.

## Requirements

- Node.js 20.18+ (developed on 26 LTS) and pnpm 10
- A Supabase project (free tier is fine). Use a separate project for development.

> **Windows:** if PowerShell says "running scripts is disabled", type `pnpm.cmd` instead of `pnpm`.

## Local setup

1. **Install dependencies**

   ```bash
   pnpm install
   pnpm exec playwright install chromium   # only for e2e tests
   ```

2. **Create `.env.local`** from `.env.example` and fill in:

   | Variable                                                    | Where to find it                                           |
   | ----------------------------------------------------------- | ---------------------------------------------------------- |
   | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Project Settings → API                          |
   | `SUPABASE_SERVICE_ROLE_KEY`                                 | Same page. Server/scripts only; never expose it            |
   | `DATABASE_URL`                                              | Database → Connect → Transaction pooler (port 6543)        |
   | `DIRECT_DATABASE_URL`                                       | Database → Connect → Session pooler or direct (port 5432)  |
   | `ALLOWED_EMAIL`                                             | The only email allowed to sign in                          |
   | `NEXT_PUBLIC_APP_URL`                                       | `http://localhost:3000` locally; your domain in production |

   Shortcut for the three trickiest values: `pnpm setup:env` asks for the Transaction pooler string
   (as copied, with `[YOUR-PASSWORD]` in it), your database password and your email, fills in both
   database URLs, and tests the connection before saving.

3. **Configure Supabase Auth** (Dashboard → Authentication):
   - _Sign In / Providers → Email:_ turn **off** "Allow new users to sign up". Keep email provider on.
   - _Multi-Factor:_ make sure **TOTP** is enabled.
   - _URL Configuration:_ set Site URL to `NEXT_PUBLIC_APP_URL` (needed in production; optional locally).

4. **Create the database tables**

   ```bash
   pnpm db:migrate
   pnpm db:check         # read-only: connections, tables, RLS, guard, owner
   ```

5. **Turn on the sign-up guard** (Authentication → Hooks → _Before User Created_):
   choose _Postgres_, schema `public`, function `hook_allowlist_signup`.

6. **Create your account and defaults.** You type the password in the terminal; it is never saved.
   On Windows you can also double-click `scripts\create-account.cmd`, which opens its own window.

   ```bash
   pnpm owner:create
   pnpm db:seed          # optional fake data: 8 clients across UK/US/EU/BD, with payments,
                         # invoices (DEMO-2026-…), a retainer and expenses
   pnpm db:seed --money  # seeded before Phase 2? adds only the demo money, deletes nothing
   pnpm db:unseed        # later: removes only the fake data, keeps what you added
   ```

7. **Run it**
   ```bash
   pnpm dev
   ```
   Open http://localhost:3000, sign in, scan the QR code with your authenticator app, and enter the code.

## Using it

- **Ctrl/Cmd+K** searches clients, projects, tasks, notes and invoices (by number or client).
- **Shortcuts:** `C` new client, `P` new project, `T` task for today, `# PixDesk

Private freelance business OS for one user: clients and pipeline, projects and tasks, invoices,
payments with fee and FX breakdown to BDT, and analytics.

## Requirements

- Node.js 20.18+ (developed on 26 LTS) and pnpm 10
- A Supabase project (free tier is fine). Use a separate project for development.

> **Windows:** if PowerShell says "running scripts is disabled", type `pnpm.cmd` instead of `pnpm`.

## Local setup

1. **Install dependencies**

   ```bash
   pnpm install
   pnpm exec playwright install chromium   # only for e2e tests
   ```

2. **Create `.env.local`** from `.env.example` and fill in:

   | Variable                                                    | Where to find it                                           |
   | ----------------------------------------------------------- | ---------------------------------------------------------- |
   | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Project Settings → API                          |
   | `SUPABASE_SERVICE_ROLE_KEY`                                 | Same page. Server/scripts only; never expose it            |
   | `DATABASE_URL`                                              | Database → Connect → Transaction pooler (port 6543)        |
   | `DIRECT_DATABASE_URL`                                       | Database → Connect → Session pooler or direct (port 5432)  |
   | `ALLOWED_EMAIL`                                             | The only email allowed to sign in                          |
   | `NEXT_PUBLIC_APP_URL`                                       | `http://localhost:3000` locally; your domain in production |

   Shortcut for the three trickiest values: `pnpm setup:env` asks for the Transaction pooler string
   (as copied, with `[YOUR-PASSWORD]` in it), your database password and your email, fills in both
   database URLs, and tests the connection before saving.

3. **Configure Supabase Auth** (Dashboard → Authentication):
   - _Sign In / Providers → Email:_ turn **off** "Allow new users to sign up". Keep email provider on.
   - _Multi-Factor:_ make sure **TOTP** is enabled.
   - _URL Configuration:_ set Site URL to `NEXT_PUBLIC_APP_URL` (needed in production; optional locally).

4. **Create the database tables**

   ```bash
   pnpm db:migrate
   pnpm db:check         # read-only: connections, tables, RLS, guard, owner
   ```

5. **Turn on the sign-up guard** (Authentication → Hooks → _Before User Created_):
   choose _Postgres_, schema `public`, function `hook_allowlist_signup`.

6. **Create your account and defaults.** You type the password in the terminal; it is never saved.
   On Windows you can also double-click `scripts\create-account.cmd`, which opens its own window.

   ```bash
   pnpm owner:create
   pnpm db:seed          # optional fake data: 8 clients across UK/US/EU/BD, with payments,
                         # invoices (DEMO-2026-…), a retainer and expenses
   pnpm db:seed --money  # seeded before Phase 2? adds only the demo money, deletes nothing
   pnpm db:unseed        # later: removes only the fake data, keeps what you added
   ```

7. **Run it**
   ```bash
   pnpm dev
   ```
   Open http://localhost:3000, sign in, scan the QR code with your authenticator app, and enter the code.

## Using it

log a payment,
`G` then `D`/`M`/`C`/`P` to jump, `/` search, `?` the list. They're off while you type in a field.

- **Money:** log payments with their platform and withdrawal fees; each one keeps the exchange rate
  of its day (or the one you type), so old totals never change. Invoices are numbered PIX-2027-001
  (restarting each year): download the PDF, send it yourself, click **Mark sent**. Overdue invoices
  show in the bell and on the dashboard. **Retainers** (Invoices → Retainers) make a draft invoice on
  their day each month, and monthly **expenses** log a copy, both when you open the app (missed
  months are caught up). Deleting the newest invoice for good (Trash) gives its number back.
- **Analytics:** revenue by month, platform, client and service; fees by platform; client lifetime
  value; retention; lead conversion by source. In ৳ or your reporting currency.
- **Demo data and your own rows:** `db:unseed` refuses while you have real invoices or payments on
  a demo client (they'd be deleted with it). Delete or move them first.
- **Bell:** reminders for tasks due today (high/urgent flagged red), overdue tasks and follow-ups.
  They're checked when you open a page (at most every 5 minutes, and right after you change a task or
  follow-up). Telegram reminders come in Phase 4.
- **Delete** moves things to Settings → Trash for 30 days, with Undo right after.

## Tests

```bash
pnpm test          # unit tests (time zones, money, FX, invoices, analytics, recurrence, My Day…)
pnpm test:e2e      # browser tests on desktop + mobile
```

The first e2e run needs Playwright's Chromium: `pnpm exec playwright install chromium`.

Signed-in e2e tests (including the Phase 1 acceptance test) need a one-time setup: double-click
`scripts\setup-e2e.cmd`. It asks for your password and one code from your phone, adds a second
authenticator named **e2e** to your account, and saves `E2E_PASSWORD` and `E2E_TOTP_SECRET` to
`.env.test.local` (git-ignored). Anyone with that file can sign in as you, so keep it to this PC;
`scripts\remove-e2e.cmd` undoes it. When you sign in yourself, the 2FA page then shows an
**Authenticator** picker: keep your phone's one selected. Without the file, those tests are skipped.
The acceptance tests create clients, a task and an invoice named "E2E …" and delete them for good
afterwards (the test invoice's number is given back, so your numbering keeps no gap).

## Deployment (Railway)

1. New service → Deploy from repo. Railway detects the `Dockerfile`.
2. Add all variables from `.env.example` (not the E2E ones). Set the three `NEXT_PUBLIC_*` values as
   **build** variables too, because Next.js bakes them into the browser bundle.
3. Run migrations from your machine against production: `DIRECT_DATABASE_URL=… pnpm db:migrate`.
4. Run `pnpm owner:create` once against production.
5. Add the production URL to Supabase → Authentication → URL Configuration.

## Backups and restore

Supabase takes daily backups on paid plans. On the free plan, run a nightly
`pg_dump "$DIRECT_DATABASE_URL" > pixdesk-$(date +%F).sql` (a scheduled job is planned for Phase 3).
Restore: `psql "$DIRECT_DATABASE_URL" < pixdesk-YYYY-MM-DD.sql` into an empty database.

## Losing your authenticator

In Supabase → Authentication → Users → your user, delete the TOTP factor. Your next sign-in sends you to
2FA setup again.
