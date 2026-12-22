# PixDesk

Private freelance business OS for one user: clients and pipeline, projects and tasks, time
tracking, invoices, payments with fee and FX breakdown to BDT, an encrypted access vault,
analytics, and automation (REST API, signed webhooks for n8n, a lead inbox, a Telegram bot, CSV
import, an installable app).

## Requirements

- Node.js 20.18+ (developed on 26 LTS) and pnpm 10
- A MySQL database: MariaDB 10.6+ or MySQL 8 (cPanel's MySQL Databases is fine). Use a separate
  database for development.
- Sign-in is the app's own: password plus a 6-digit code from an authenticator app. Backups are
  files in a private folder. Nothing else is needed (no Supabase since step M3 of
  [docs/plans/mysql-migration.md](docs/plans/mysql-migration.md)).

> **Windows:** if PowerShell says "running scripts is disabled", type `pnpm.cmd` instead of `pnpm`.

## Local setup

1. **Install dependencies**

   ```bash
   pnpm install
   pnpm exec playwright install chromium   # only for e2e tests
   ```

2. **Create `.env.local`** from `.env.example` and fill in:

   | Variable                                                         | Where to find it                                           |
   | ---------------------------------------------------------------- | ---------------------------------------------------------- |
   | `DATABASE_URL`                                                   | `mysql://user:password@host:3306/database` (see below)     |
   | `ALLOWED_EMAIL`                                                  | The only email allowed to sign in                          |
   | `NEXT_PUBLIC_APP_URL`                                            | `http://localhost:3000` locally; your domain in production |
   | `VAULT_KEY`, `VAULT_KEY_VERSION`                                 | Required. Made by `pnpm vault:init` (see below)            |
   | `BACKUP_DIR`                                                     | Folder for backups (server: outside the website and app)   |
   | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_MODE` | Optional: `pnpm telegram:init` (see Telegram below)        |
   | `CRON_SECRET`                                                    | Optional: `pnpm cron:init` (see Background jobs below)     |

   Shortcut for the database: `pnpm setup:env` (or double-click `scripts\mysql-env.cmd`) asks
   for the cPanel MySQL user's password, tests the dev and live databases, and saves
   `MYSQL_DEV_URL`, `MYSQL_LIVE_URL` and, if it isn't MySQL yet, `DATABASE_URL` (= dev). Your PC's
   address must be allowed in cPanel → Remote MySQL.

   **Vault key:** `pnpm vault:init` adds a random `VAULT_KEY` to `.env.local` without printing it.
   Copy it into your password manager and into the live app's environment. It encrypts the vault's
   secrets and your authenticator keys and signs the session cookie, so **sign-in needs it**.
   **Without it nobody, including you, can read the vault's secrets**, and backups can't bring them
   back either. (Lost authenticator keys can be replaced: see "Losing your phone" below.)

3. **Create the database tables**

   ```bash
   pnpm db:migrate
   pnpm db:check         # read-only: connection, utf8mb4, tables, migrations, triggers, owner
   ```

4. **Create your account and defaults.** You type the password (12 characters or more); only its
   bcrypt hash is stored. On Windows, double-click `scripts\create-account.cmd`, which opens its
   own window.

   ```bash
   pnpm owner:create
   pnpm db:seed          # optional fake data: 8 clients across UK/US/EU/BD, with payments,
                         # invoices (DEMO-2026-…), a retainer and expenses
   pnpm db:seed --money  # seeded before Phase 2? adds only the demo money, deletes nothing
   pnpm db:unseed        # later: removes only the fake data, keeps what you added
   ```

5. **Run it**
   ```bash
   pnpm dev
   ```
   Open http://localhost:3000, sign in, scan the QR code with your authenticator app, and enter the
   code. Afterwards, **Settings → Security** changes your password, adds or removes authenticator
   apps, and signs out other devices. A device stays signed in for 30 days after its last use.

## Using it

- **Ctrl/Cmd+K** searches clients, projects, tasks, notes and invoices (by number or client).
- **Shortcuts:** `C` new client, `P` new project, `T` task for today, `$` log a payment, `S` start or
  stop the timer, `G` then `D`/`M`/`C`/`P` to jump, `/` search, `?` the list. They're off while you
  type in a field.
- **Time:** start a timer from the header, a task row or a project; only one runs at a time and it
  survives reloads. Add time by hand on the Time page. A timer left running over 10 hours shows a
  warning (Stop at… sets the real end time). Projects show your effective hourly rate; **Bill time**
  adds unbilled hours to a draft invoice in exact minutes.
- **Revisions:** log them on the project's Revisions tab; past the included ones they're "extra" and
  can be billed at the project's extra revision price.
- **Templates** (Settings → Templates): a new project can start from one, which adds its tasks (due
  in work days from the start date) and checklist. "Save as template" on any project.
- **Calendar:** month, week and agenda views of deadlines, tasks, follow-ups, payment and invoice
  due dates and retainer runs, with a filter per kind.
- **Access vault** (client page → Access): platform access with an optional secret and notes, both
  encrypted. Revealing one asks for a code from your authenticator; the vault then stays unlocked for
  5 minutes and each value hides after 30 seconds. Every reveal is in the activity log.
- **Money:** log payments with their platform and withdrawal fees; each one keeps the exchange rate
  of its day (or the one you type), so old totals never change. Invoices are numbered PIX-2027-001
  (restarting each year): download the PDF, send it yourself, click **Mark sent**. Overdue invoices
  show in the bell and on the dashboard. **Retainers** (Invoices → Retainers) make a draft invoice on
  their day each month, and monthly **expenses** log a copy, both from the background jobs (missed
  months are caught up). Deleting the newest invoice for good (Trash) gives its number back.
- **Analytics:** revenue by month, platform, client and service; fees by platform; client lifetime
  value; retention; lead conversion by source; effective hourly rate by client and service; capacity.
- **Demo data and your own rows:** `db:unseed` refuses while you have real invoices or payments on
  a demo client (they'd be deleted with it). Delete or move them first.
- **Bell:** tasks due today (high/urgent flagged red), overdue tasks, follow-ups, overdue invoices,
  deadlines (the work day before, on the day and when passed), forgotten timers, new leads from the
  lead inbox and paused webhooks. Checked every minute by the background jobs and when you open a
  page. Chosen kinds also go to Telegram.
- **Delete** moves things to Settings → Trash for 30 days, with Undo right after.

## Automation

- **REST API** (Settings → API): make a personal key with only the scopes it needs (for example
  `tasks:write` and `payments:read`). The key (`pdk_…`) is shown once; only its hash is stored.
  Endpoints under `/api/v1` for clients, projects, tasks, payments and invoices, with examples on
  the settings page and an OpenAPI file at `/api/v1/openapi.json`. Send
  `Authorization: Bearer pdk_…`. Money is `{ "amount": "500.00", "currency": "USD" }`, days are
  `YYYY-MM-DD` (Dhaka), times ISO UTC; lists return `{ data, nextCursor, total }`. Writes follow
  the app's own rules (duplicate clients → 409, fee and FX snapshots, invoice numbers) and show
  "via API: <key name>" in the activity log. 120 calls a minute per key.
- **Webhooks** (Settings → Webhooks): `client.created`, `client.stage_changed`,
  `project.status_changed`, `task.completed`, `task.overdue`, `invoice.sent`, `invoice.paid`,
  `payment.received`. The body is `{ id, type, createdAt, data, previous? }`, where `data` is the
  object as the API returns it. Each request is signed:
  `PixDesk-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" with your secret>`;
  reject it if `t` is more than 5 minutes off. Test vector: secret `whsec_test`, t `1766000000`,
  body `{"id":"evt"}` → `da6897ec4538c0898757bbe72c27d0564d69a775605fcd7eabe81a34ea895dbf`. Failed
  deliveries retry after 1 min, 5 min, 30 min, 2 h and 12 h; after 24 hours of failures the webhook
  is paused (bell + Telegram) and keeps queueing until you resume it. The settings page has the
  delivery log, Resend, Send test, and an n8n Code node that checks the signature.
- **n8n:** import `docs/n8n/payment-to-task.json` (payment received → "Thank-you message" task):
  turn on the Webhook node's Raw Body, paste your signing secret into the Code node (self-hosted
  n8n needs `NODE_FUNCTION_ALLOW_BUILTIN=crypto`), add a Header Auth credential
  `Authorization: Bearer pdk_…` named "PixDesk API key", put your PixDesk address in the HTTP
  Request node, then add the n8n webhook URL in PixDesk → Settings → Webhooks.
- **Lead inbox** (Settings → Integrations): a secret link per source (website form, Calendly, n8n).
  Posts (JSON or a plain HTML form; Calendly bookings are recognised) become a New lead with a
  follow-up today (or the booked call time), a first note with everything sent, and a bell alert;
  someone you already have gets a note instead. A ready HTML form is shown with the link (hidden
  `_hp` field against bots, `_redirect` for your thank-you page). 20 posts an hour per link.
- **Calendar feed** (same page): a secret `.ics` link of deadlines, tasks, follow-ups and money due.
  Google Calendar → Other calendars → From URL. Anyone with the link can read the titles: make a new
  link to cut it off.
- **Telegram:** create a bot with @BotFather, then double-click `scripts\telegram-init.cmd` (or
  `pnpm telegram:init`) and paste the token; restart PixDesk, open Settings → Telegram and click
  "Link my chat". You get a 9:00 Dhaka digest (editable days; days off only when something is
  overdue), instant alerts for the kinds you pick (held 22:00–08:00), and `/today`, `/task Send
audit to Acme tomorrow`, `/lead Jane jane@shop.com`, `/paid acme $500` (shows the fees and net
  in ৳, logs only when you tap Confirm). The bot answers only your linked chat. On your PC it polls
  Telegram (`TELEGRAM_MODE=polling`); the live server uses a webhook (`TELEGRAM_MODE=webhook`).
  Only one of them can receive messages, so the PC stops polling once the live webhook is set.
- **CSV import** (Settings → Data → Import CSV): clients, projects or payments, up to 5,000 rows.
  Columns are guessed (PixDesk's own export maps itself); "Check rows" shows what's ready, notes,
  duplicates and errors before anything is saved. Each import can be undone for 30 days.
- **Install the app:** Settings → Install the app (Chrome/Edge), or on iPhone Safari → Share → Add
  to Home Screen. The service worker caches only static files; your data is never stored offline.
- **Background jobs** run once a minute inside the server: reminders, retainers, repeating
  expenses, the daily backup, `task.overdue`, webhook delivery and Telegram. Each job claims its
  work in the database, so a second server (your PC and the live one) never doubles anything. For a
  host that puts idle apps to sleep, `pnpm cron:init` sets `CRON_SECRET`; then call
  `POST /api/cron` with `Authorization: Bearer <CRON_SECRET>` every few minutes (a cron job or an
  n8n Schedule node). `SCHEDULER=off` turns the built-in ticker off.

## Tests

```bash
pnpm test          # unit tests (time zones, money, FX, invoices, analytics, vault crypto, backups…)
pnpm test:e2e      # browser tests on desktop + mobile
pnpm test:e2e:build # the same on a production build (faster; skips the local-webhook test)
```

The first e2e run needs Playwright's Chromium: `pnpm exec playwright install chromium`.

Signed-in e2e tests (including the Phase 1–4 acceptance tests) need a one-time setup: double-click
`scripts\setup-e2e.cmd`. It asks for your password and one code from your phone, adds a second
authenticator named **e2e** to your account, and saves `E2E_PASSWORD` and `E2E_TOTP_SECRET` to
`.env.test.local` (git-ignored). Anyone with that file can sign in as you, so keep it to this PC;
`scripts\remove-e2e.cmd` undoes it. When you sign in yourself, the 2FA page then shows an
**Authenticator** picker: keep your phone's one selected. Without the file, those tests are skipped.
The acceptance tests create clients, projects, tasks, time, a payment, a vault entry, an invoice,
an API key, a webhook (to a receiver inside the test), a lead link and a CSV import, all named
"E2E …", and delete them for good afterwards (the test invoice's number is given back, so your
numbering keeps no gap). The e2e server runs with `TELEGRAM_MODE=off`.

## Deployment

PixDesk is moving to cPanel "Setup Node.js App" at https://crm.pixgads.com, with its database in
cPanel MySQL (Railway is dropped). The steps are written in M5 and M6 of
[docs/plans/mysql-migration.md](docs/plans/mysql-migration.md). On start the live server sets the
Telegram webhook to `<NEXT_PUBLIC_APP_URL>/api/telegram`; your PC then stops polling.

**Moving data from Supabase** (done once, in M1): `pnpm db:copy-supabase --dry-run`, then
`pnpm db:copy-supabase`. It reads `SUPABASE_DATABASE_URL` (changing nothing there), copies every
table into `DATABASE_URL` with the same ids, and compares every value before committing.

## Backups and restore

**Automatic:** the first time you open PixDesk each day (Dhaka time) it saves a gzipped JSON
backup of all your data in the folder `BACKUP_DIR` (on your PC without it: `backups/app`, which
git ignores). It keeps the newest 30, plus the first backup of each month for a year. On the server,
put the folder outside the website and the app folder (for example
`/home/<cPanel user>/pixdesk-backups`), so nobody can open it from a browser and a deploy never
touches it; without `BACKUP_DIR` the live app takes no backups. Settings → Data lists them with
**Download**, has **Back up now**, and downloads everything as CSVs (one per table, for
spreadsheets) or as the JSON backup. Vault secrets stay encrypted in every backup and are left out
of the CSVs.

**Off-site copy:** once a week the Telegram bot sends the newest backup to your chat, encrypted
with `VAULT_KEY` (`.json.gz.enc`), so losing the hosting account doesn't lose your data and
Telegram can't read it. Settings → Telegram shows when it last went and has **Send a backup copy
now**. Keep those files; `pnpm db:restore` reads them directly.

**Local backup:** `pnpm db:backup` saves one to `backups/` (git-ignored) on this computer.

**Restore** (from your computer, because it replaces data):

```bash
pnpm db:restore backups/file.json.gz --dry-run   # checks everything, changes nothing (any account)
pnpm db:restore backups/file.json.gz             # into an account with no clients/projects/money yet
pnpm db:restore backups/file.json.gz --replace   # replaces everything; asks you to type the
                                                 # account email and saves the current data first
```

It restores into the account for `ALLOWED_EMAIL` (run `pnpm owner:create` first on a new database),
refuses a backup newer than the database (run `pnpm db:migrate` first), and checks
every value inside a transaction before committing. Vault secrets come back readable only with the
same `VAULT_KEY`. Files from Settings → Data (`.json`, `.json.gz`) and the weekly Telegram copy
(`.json.gz.enc`, read with the `VAULT_KEY` in `.env.local`) all work, and so do backups taken on
Supabase before the move to MySQL. The live site has no terminal: restore from your PC against the
live database (cPanel → Remote MySQL lets this PC in for a moment).

**Moving the old backup files from Supabase** (done once, in M3): `pnpm backups:copy-supabase`.

**Whole database instead:** cPanel → phpMyAdmin → Export (or `mysqldump` with the same details
as `DATABASE_URL`), and Import into an empty database.

**Rotating the vault key:** `pnpm vault:rotate` re-encrypts every secret with a new key and keeps the
old one as `VAULT_KEY_OLD` in `.env.local`. Save the new key, update all four `VAULT_KEY*` variables
in the live app's environment, then remove the `_OLD` pair once nothing uses the old key.

## Forgot your password, or lost your phone

- **Forgot your password:** double-click `scripts\create-account.cmd` and type a new one. Every
  device is signed out.
- **Lost your phone** (and have no other authenticator in Settings → Security): double-click
  `scripts\reset-2fa.cmd`. It removes your authenticators (after you type your email) and signs
  every device out; your next sign-in shows a new QR code. Run `scripts\setup-e2e.cmd` again if you
  use the browser tests.

Both work on the database directly, so the PC needs access to it (after go-live: cPanel → Remote
MySQL, add this PC's address for a moment).

**Moving sign-in from Supabase** (done once, in M2): `pnpm auth:copy-supabase --dry-run`, then
`pnpm auth:copy-supabase`. It copies your bcrypt password hash and your authenticators, so the same
password and codes keep working.
