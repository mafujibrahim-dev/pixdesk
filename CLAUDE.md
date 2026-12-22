# PixDesk — notes for Claude

Private, single-user freelance business OS. Full product spec: `BUILD_SPEC.md`. Build phase by phase;
show a plan and wait for "go" before each phase.

## Stack

- Next.js 15 App Router, TypeScript strict (`noUncheckedIndexedAccess` on), pnpm
- MySQL (MariaDB 10.11 on cPanel): Drizzle `mysql-core` + `mysql2`, migrations in `drizzle/`.
  Sign-in is the app's own (since M2): bcrypt password + TOTP codes + a sessions table behind a
  signed cookie. Backups are files in `BACKUP_DIR`. No Supabase in the app since M3
  (`docs/plans/mysql-migration.md`)
- Tailwind v4 + shadcn/ui (new-york, neutral), lucide icons, next-themes
- Zod v4 for every form/API input. Vitest (unit), Playwright (e2e)
- Hosting: cPanel "Setup Node.js App" (Node 22, LiteSpeed) at crm.pixgads.com. GitHub builds a
  release, a cron script on the server installs it (`docs/deploy.md`)

## Commands

| Task                       | Command                                                             |
| -------------------------- | ------------------------------------------------------------------- |
| Dev server                 | `pnpm dev`                                                          |
| Unit tests                 | `pnpm test`                                                         |
| E2E tests                  | `pnpm test:e2e` (needs `.env.test.local` for signed-in tests)       |
| E2E on a production build  | `pnpm test:e2e:build` (faster; skips the local-webhook test)        |
| Types / lint               | `pnpm typecheck`, `pnpm lint`                                       |
| New migration from schema  | `pnpm db:generate`                                                  |
| Custom SQL migration       | `pnpm drizzle-kit generate --custom --name=<name>`                  |
| Apply migrations           | `pnpm db:migrate`                                                   |
| Fill MySQL URLs            | `pnpm setup:env`, or double-click `scripts/mysql-env.cmd`           |
| Check DB setup             | `pnpm db:check` (read-only; never prints secrets)                   |
| Supabase → MySQL (once)    | `pnpm db:copy-supabase [--dry-run]` (done in M1)                    |
| Account / new password     | `pnpm owner:create`, or double-click `scripts/create-account.cmd`   |
| Lost phone (2FA reset)     | double-click `scripts/reset-2fa.cmd` (`pnpm owner:reset-2fa`)       |
| Sign-in from Supabase      | `pnpm auth:copy-supabase [--dry-run]` (done in M2)                  |
| Backup files from Supabase | `pnpm backups:copy-supabase [--dry-run]` (done in M3)               |
| Fake data                  | `pnpm db:seed` (`--reset` to replace), `pnpm db:unseed` to remove   |
| E2E sign-in (one time)     | double-click `scripts/setup-e2e.cmd` (`remove-e2e.cmd` undoes it)   |
| Vault key                  | `pnpm vault:init` (adds VAULT_KEY, never prints it), `vault:rotate` |
| Local backup / restore     | `pnpm db:backup`, `pnpm db:restore <file> [--dry-run\|--replace]`   |
| Telegram bot token         | double-click `scripts/telegram-init.cmd` (or `pnpm telegram:init`)  |
| Files for the server       | `pnpm live:env` (makes `live/pixdesk-starter.zip`; holds the keys)  |
| Rehearse the deploy script | `bash deploy/rehearse.sh` (stand-in web server, pretend releases)   |
| Cron secret (optional)     | `pnpm cron:init` (adds CRON_SECRET for `POST /api/cron`)            |

## This machine (Windows)

- Node 26 at `C:\Program Files\nodejs`. PowerShell blocks `.ps1`, so the user runs **`pnpm.cmd`**, not `pnpm`.
- Claude's own shells see a private copy of `%APPDATA%`: global npm installs made there are invisible
  to the user. Install user-facing tools from the user's terminal. In Claude's shells, prepend
  `$env:APPDATA\npm;C:\Program Files\nodejs` to PATH.
- The user can't type into the app's terminal panel. For anything interactive (passwords), launch a
  separate window with a `.cmd` (see `scripts/create-account.cmd`). Hidden prompts look frozen: show `*`.
- Next `output: "standalone"` needs symlink rights; it's on only when `BUILD_STANDALONE=1` (the
  GitHub build). To build a release here: a copy of the repo installed with `--config.node-linker=hoisted`.
- Dev server for the preview pane: `.claude/launch.json` (`pixdesk-dev`, port 3000).
- The dev DB is `pixgads_crm_dev` on cPanel MySQL (`crown.mywhiteserver.com:3306`), reached through
  the Remote MySQL access host `103.237.%` (remove it after go-live). `pixgads_crm_live` is for the
  live app only. Supabase is frozen as a fallback since M1 (`SUPABASE_DATABASE_URL`, read-only use).
- This PC's clock ran ~6 s behind real time (measured 2026-12-20 against both databases and Google).
  Columns defaulted by the database and times set in JS can then disagree by seconds; harmless,
  but don't compare the two kinds. Windows → Time → Sync now fixes it.
- Background code started from `instrumentation.ts` (ticker, Telegram poller) keeps the module it
  started with: restart the dev server to test changes to it.

## Layout

- `src/app/(auth)` login, `/login/mfa`, `/setup-2fa`: plain forms posting to the route handlers
  `src/app/auth/login` and `auth/code` (303 redirects); `auth/signout` (POST), `auth/expired` (clears
  the cookie only if its session is really gone)
- `src/app/(app)` signed-in sections; `layout.tsx` calls `requireOwner()`
- `src/middleware.ts` routes every request by the session cookie's stage (`src/lib/auth/access.ts`);
  it only checks the signature. `src/lib/auth/`: `totp.ts`, `password.ts` (bcryptjs),
  `session-cookie.ts` (Web Crypto, runs in middleware), `device.ts`; `src/server/auth.ts` (sessions,
  codes, authenticator setup), `security.ts` (Settings → Security), `keys.ts` (VAULT_KEY)
- `src/db/schema.ts` all tables; `drizzle/` MySQL migrations (`0002_client_stage_dates.sql`, the
  won/lost date triggers, is hand-written); the Postgres ones sit in `archive/drizzle-postgres/` until M6
- `src/lib/` time, money, allowlist, rate limit, env, i18n, phone/countries, duplicates, recurrence,
  `day.ts` (My Day/pipeline/reminder rules), `search-text.ts`, `fx.ts` (rates, fees, settle),
  `invoice.ts`, `recurring.ts` (monthly runs), `analytics.ts`, `timekeeping.ts`, `hourly.ts`,
  `revisions.ts`, `templates.ts`, `calendar.ts` (ranges, deadline reminder rule), `vault-crypto.ts`
  (AES-256-GCM, unlock cookie), `backup-format.ts` (table order, CSV rules), `backup-rows.ts`
  (portable rows: ISO times, parsed JSON, exact money; both databases), `backup-files.ts` (folder
  names, path check, keep rule), `backup-crypto.ts` (encrypted off-site copy), Phase 4: `api-keys.ts`
  - `api-scopes.ts` (browser-safe), `api-format.ts`, `api-routes.ts` (endpoint table), `webhooks.ts`
  - `webhook-events.ts` (activity → event, signing, retries), `lead-inbox.ts`, `ics.ts`,
    `telegram.ts` (commands, digest), `csv-parse.ts`, `import.ts`; pure, unit-tested.
    `messages/en.ts` all UI text
- Invoice PDFs: `src/server/invoice-pdf.tsx` (@react-pdf, in `serverExternalPackages`). Fonts in
  `assets/fonts` (Noto Sans Bengali for ৳; `deploy/package.sh` copies `assets/`). Bangla conjuncts render
  imperfectly in react-pdf: keep invoice text English.
- `src/server/` server-only data layer: `core.ts` (`action()` wrapper, `live()/owned()` owner scoping,
  `logActivity`, `UserError`, `kickWebhooks`), one module per area, `actions/*` are the "use server"
  entry points. Phase 4: `api/*` (REST resources + `router.ts`), `api-keys.ts`, `webhooks.ts`
  (outbox dispatcher), `scheduler.ts` (ticker + `/api/cron`), `telegram.ts`, `inbox.ts` (lead links,
  calendar feed), `import.ts`, `context.ts` (`withSource`: "via API/Telegram" on activity rows),
  `payment-defaults.ts` (fee/currency defaults shared by API and Telegram)
- `src/app/api/*` machine endpoints: `v1/[[...path]]`, `cron`, `hooks/lead/[token]`,
  `calendar/[file]`, `telegram`. `src/instrumentation.ts` starts the ticker and the bot
- `src/components/` UI by area (`clients/`, `projects/`, `tasks/`, `my-day/`, `shell/`, `ui/`)
- `scripts/` CLI scripts (own DB client in `lib.ts`; never import `src/db`, which is server-only).
  `restore-core.ts` is backup/restore on MySQL, shared by `db-restore.ts` and `copy-supabase.ts`
- `e2e/phase{1,2,3,4}.spec.ts` acceptance tests; each makes its own "E2E …" client and purges it.
  `pages.spec.ts` opens every page at both sizes (add new pages to its list). `signInAsOwner()`
  reuses the run's first session; `{ fresh: true }` for a test that signs out. Never run two
  Playwright runs at once: codes work once, and each teardown signs out all test sessions
- `deploy/server/` what lives on the server: `app.js` (startup file: settings file, then the release
  named in `current`) and `deploy.sh` (cron: install, go back, `/api/cron`). `deploy/package.sh` packs a
  standalone build, `scripts/release-migrate.ts` is bundled into it as `migrate.cjs`,
  `.github/workflows/release.yml` builds it (by hand only, no secrets) and tries it against an empty MariaDB
- `docs/plans/` phase plans, `docs/n8n/` the importable n8n workflow

## Rules (from the spec — non-negotiable)

- **Time:** store UTC; "today" is the Asia/Dhaka day. Use `src/lib/time.ts`, never `new Date().toISOString().slice(0,10)`.
  Work week Sun–Thu by default (`settings.work_days`).
- **Money:** `bigint` minor units + `char(3)` currency. Never floats. Parse with `parseToMinor`, show with `formatMoney` (BDT = ৳).
- **FX (Phase 2):** each payment/invoice/expense stores its own rate snapshot; manual override allowed.
- **Soft delete only:** set `deleted_at`; queries must filter `deleted_at IS NULL`. Trash keeps 30 days.
- **Activity log:** `summary` in "Entity: Before → After" form.
- **Server actions** go through `action()` in `src/server/core.ts`: it already calls `revalidatePath`,
  so clients must not call `router.refresh()` after one (it only adds a slow round trip).
- **`?new=1` handlers** strip the param with `window.history.replaceState`, never `router.replace`:
  right after a cross-page navigation `router.replace` stalls Next's router queue and later server
  actions never run (e2e `phase2.spec.ts` covers this).
- **Server pages must not import runtime values from a `"use client"` module** (they get a client
  reference, not the value). Shared constants live in `src/lib`.
- **Money:** every payment/invoice/expense stores its own rate and converted amounts; analytics and
  totals sum those stored columns, never today's rate. Fee profiles are DB rows (Settings → Money).
  Invoice numbers come from `invoice_counters` (row locked by the upsert); demo invoices use
  `DEMO-YYYY-NNN` and never touch it. Purging invoices lowers the counter to the highest number
  still in use (only trailing numbers come back).
- **Retainers and repeating expenses** run in the page-load sync (`notifications.ts`), claiming each
  row by compare-and-set on `next_on` before creating anything.
- **MySQL writes:** there is no `RETURNING`. New rows get their id from `$defaultFn` (`$returningId()`
  hands it back); compare-and-set claims check `matched(result) === 1` (`core.ts`). Insert-unless-it-
  exists is `.onDuplicateKeyUpdate(keepExisting)`, a claim by unique key is `insertOnce()`; never
  `INSERT IGNORE` (it hides real errors). Need a row's values after an update? `select … for update` first.
- **MySQL reads:** aggregates and `count(*)` come back as text: add `.mapWith(Number)`; boolean
  expressions are 0/1: map them. JSON columns arrive already parsed (mysql2). NULLs sort first on
  `asc` (Postgres: last): sort by ``asc(sql`${col} is null`)`` first where order matters. Text
  compares are case-insensitive (`utf8mb4_unicode_ci`), so `like` (not `ilike`). `.offset()` needs
  `.limit()`.
- **Raw `sql` templates** use MySQL syntax: `now(3)`, `interval 5 minute`, `timestampdiff`,
  `sum(case when … then … end)`, `json_unquote(json_extract(…))`; a moment goes in as `sqlTime(date)`.
  Drag-to-reorder sets `sort_order` with `positionCase(col, ids)`.
- **Demo data** has `is_demo = true`; `db:unseed` removes only that.
- **Vault:** secrets/notes only ever stored as `v<version>.<nonce>.<ct>` with AAD `<entry id>:<field>`.
  Never log, return or revalidate a plaintext value; reveal is a read-only action needing the
  unlock cookie (fresh TOTP, 5 min). Never print `VAULT_KEY`.
- **Backups:** a new owner-scoped table must be added to `BACKUP_TABLES` (parents first); a unit
  test fails otherwise. Daily backup claims `settings.backup_taken_on` by compare-and-set. Rows go
  through `backup-rows.ts`; files are version 2 (MySQL), version 1 (Postgres) still restores.
  Files live in `BACKUP_DIR` as `<owner id>/<time>-<kind>.json.gz` (`backup-files.ts`: names, the
  path check, keep rule = newest 30 + first of each month for 12 months); written to a temp name,
  then renamed. In production without `BACKUP_DIR`: no backups (a folder in the app would be wiped by
  a deploy). The weekly off-site copy (`server/offsite.ts`, from the scheduler) is the newest
  backup sealed with `backup-crypto.ts` (key derived from VAULT_KEY) and sent by Telegram
  `sendDocument`, claimed per week on `settings.offsite_sent_on`.
- **Sign-in data** (`auth_factors`, `sessions`, `AUTH_TABLES`): never in backups, copies or restores.
  Authenticator keys are stored encrypted (AAD `<factor id>:totp`); a code is spent by
  compare-and-set on `last_used_step` (works once). Session tokens are stored as SHA-256 only; a
  finished sign-in gets a new token. Server pages can't change cookies: a dead session goes to
  `/auth/expired`. Times on `sessions` are set from JS (compared with `Date.now()`).
- **Sign-in steps are form POSTs to route handlers** that answer with a 303 (one page load each),
  not server actions: an action that sets a cookie and redirects makes Next refresh the route, and a
  click during that refresh got stuck (e2e smoke, sidebar right after sign-in). They check the
  Origin themselves. The e2e browser's user agent ends in ` PixDeskE2E`; the global teardown signs
  those sessions out.
- **UI text:** only in `messages/en.ts`. Empty states always have a CTA.
- **`/api/*` routes** skip the session middleware and must check credentials themselves (API key,
  link token, Telegram secret, cron secret); `src/lib/api-guard.test.ts` fails otherwise. New REST
  endpoints go in `src/lib/api-routes.ts` and `HANDLERS` in `src/server/api/router.ts` (tested).
- **Webhook events** come only from `logActivity` (outbox row in the same transaction, mapped by
  `eventForActivity`). Bulk inserts (CSV import) bypass it on purpose. Never hold a transaction open
  while doing slow work: claim rows (lease/compare-and-set), then work, then write.
- **Secrets shown once:** API keys, webhook secrets and link tokens are stored as hashes (or
  encrypted with VAULT_KEY for webhook secrets) and returned only by the create action.
- **Relative times in client components** use `<Ago>` (server and browser render moments apart).

## Security decisions

- Access = allowlisted email (`ALLOWED_EMAIL`) + password (bcrypt) + a 6-digit TOTP code (checked
  in the app, one step either side, each code once) → a session at stage "ok". The middleware checks
  the cookie's HMAC (key derived from `VAULT_KEY`) and expiry; `requireOwner()` checks the session
  row, so sign-out and "sign out other devices" take effect at once. Idle limit 30 days; the step
  between password and code 10 minutes. There are no sign-ups: the one account comes from
  `pnpm owner:create`, and the login refuses other emails (bcrypt still runs, so timing says nothing).
- Limits are counted in the database (`rate_limits`, `src/server/limits.ts`), so restarts and extra
  copies of the app don't reset them. Sign-in: 5 / 15 min per address **and** 30 / 15 min for all unknown
  browsers together (addresses can be faked). A browser that finished a sign-in before carries a
  signed `pixdesk_device` cookie and has its own 5 / 15 min, so a flood can't lock the owner out.
  Codes: 5 wrong ones end a half-finished sign-in, 10 per hour across sign-ins. Vault codes
  5 / 15 min. A new password signs out the other devices. API and lead-link limits stay in memory.
- Recovery is on the database (no email): `create-account.cmd` sets a new password, `reset-2fa.cmd`
  removes the authenticators. Settings → Security never removes the last authenticator.
- No row-level security on MySQL (RLS only guarded Supabase's public API, which the app no longer
  uses for data). The app is the only way in: **every query must filter by `ownerId` from
  `requireOwner()`** (`live()`/`owned()`). Every `owner_id` has a foreign key to `users`.
- Secrets only in env. `server-only` guards `src/db` and `src/lib/server-env.ts`.

## Decisions log

- 2026-12-17 Phase 0: Drizzle over Prisma (SQL-first, RLS policies in schema). Password + TOTP over magic link
  (no dependency on email delivery). Railway hosting. Cloud Supabase dev project (no Docker locally).
  Invoice numbers restart yearly (PIX-2027-001). Tags as `text[]` on clients. Configurable lead sources and
  project statuses are tables; client stage is a fixed enum (analytics depend on it).
- 2026-12-17 Phase 0 done: Supabase project "Pixdesk" (eu-west-1, free plan). Migrations 0000–0001 applied,
  owner created with verified TOTP, seed loaded (8 clients, 4 projects, 10 tasks). An empty
  `public."PixdeskDB"` starter table exists that isn't ours; left in place (user can delete it).
  Playwright e2e not yet run (needs Chromium download + `.env.test.local`).
- 2026-12-17 Phase 1 built (1a–1f): clients/pipeline, client page, projects/tasks/checklists/updates/links,
  repeating tasks, My Day, dashboard, Ctrl+K search (pg_trgm), bell reminders, shortcuts, Trash.
  Reminders sync on page load (throttled 5 min via `settings.notifications_synced_at`, reset after task/
  follow-up changes) inside a Suspense'd bell; no cron route until Phase 4 adds a scheduler.
  E2E signs in with its own TOTP factor named "e2e" (the 2FA page shows a picker when >1 factor).
  Dev latency to eu-west-1 is ~2–4 s per action from Bangladesh; production should sit near the DB.
- 2026-12-18 Phase 2 built (2a–2f): FX (fawazahmed0 API, cached per day, manual override), fee and
  payment profiles, payments, invoices + PDF, retainers, expenses, client/dashboard money, Analytics
  (recharts, validated dataviz palette in `globals.css` `.viz`). Payment currency must match a linked
  invoice. No invoice email (download + Mark sent). The owner made a real invoice for demo client
  Hannah Lopez while testing, so `db:unseed` now refuses when real money hangs off demo clients;
  demo money for existing seeds via `db:seed --money`.
- 2026-12-18 Phase 3 built (3a–3g): time tracking (one running timer, DB-backed), effective hourly
  rate + capacity + bill time (exact minutes, appends to the client's draft), revisions (extra ones
  billable), project templates (3 editable starters, due dates in work days), calendar + deadline and
  forgotten-timer reminders, access vault (AES-256-GCM in app, `VAULT_KEY` env, TOTP unlock via
  Supabase `challengeAndVerify`, signed httpOnly cookie), CSV/JSON export, daily gzipped backup to the
  private Storage bucket `backups` (newest 30, from the page-load sync), `db:backup`/`db:restore`
  (json_populate_recordset, value check in a transaction). New dependency: fflate. All 6 desktop e2e
  tests pass. The owner must keep `VAULT_KEY` in a password manager and Railway.
- 2026-12-19 Phase 4 built (4a–4f): REST API (`pdk_` keys, SHA-256 hashed, scoped, 120/min),
  signed webhooks (outbox via logActivity, Stripe-style HMAC, retries 1m→12h, pause after 24 h),
  scheduler (in-process ticker every minute + optional `/api/cron`), lead inbox (secret links,
  Calendly, duplicates → note), `.ics` calendar feed instead of Google OAuth, Telegram bot (polling
  on PC, webhook live; one-time /start code; digest 09:00 work days + off days if overdue; quiet
  22–08; /paid confirms before saving), CSV import (one transaction, undo), PWA (static-only cache).
  No new packages. Migrations 0005–0010. Telegram tested end to end against a stand-in API
  (`TELEGRAM_API_URL`); the real bot and n8n need the live deployment (4g, host not chosen yet:
  Railway or cPanel Node 22).
- 2026-12-20 Hosting: Railway dropped for cPanel "Setup Node.js App" (crm.pixgads.com), which can't
  reach Supabase, so the database moves to cPanel MySQL (MariaDB 10.11) in steps M1–M6
  (`docs/plans/mysql-migration.md`). Search loses typo tolerance (Telegram /paid keeps it, in JS).
- 2026-12-20 M1 done: schema on `mysql-core` (char(36) UUIDs, datetime(3) UTC, JSON lists, enums,
  checks; "one running timer" = stored generated `is_running` + unique index), every query and
  script on MySQL, migrations 0000–0002. `db:copy-supabase` copied 34 tables / 3,452 rows into
  `pixgads_crm_dev` and compared every value (plus a plain-SQL totals check). Found: mysql2 parses
  JSON columns itself, so the JSON column type must not parse again. Pages answer in ~0.3–0.6 s
  (Supabase was 2–4 s). Sign-in is still Supabase Auth (M2 replaces it). Faster pages exposed a
  hydration mismatch in Trash ("Deleted 5 seconds ago" via `relative()`) that swallowed clicks and
  failed e2e phase 1; it now uses `<Ago>`.
- 2026-12-22 M2 done: the app's own sign-in replaces Supabase Auth. Supabase's bcrypt hash and both
  TOTP keys were plain to read, so `auth:copy-supabase` moved them: same password, same codes,
  nothing to scan. New: `users.password_hash`, `auth_factors`, `sessions` (migration 0003),
  Settings → Security, `reset-2fa.cmd`. Packages: bcryptjs, qrcode; `@supabase/ssr` removed.
  VAULT_KEY is required now. Found: the daily backup's prune used OFFSET without LIMIT (MySQL
  error since M1); each failure reset the day's claim, so every page load took another backup
  (11 on 2026-12-22). Pruning now has a limit and is best-effort. Restore accepts a backup older than
  the database. Sign-in steps became plain form POSTs to route handlers: as server actions
  (cookie + redirect) they left Next's router stuck for the next click. Unit 238, e2e 11/11 desktop.
- 2026-12-22 M3 done: backups are files in `BACKUP_DIR` (PC: `backups/app`), kept as the newest 30 +
  the first of each month for a year; Settings → Data unchanged (shows a file that isn't here).
  Weekly off-site copy: the newest backup, AES-256-GCM with a key derived from VAULT_KEY, sent by
  the Telegram bot (tested end to end against a stand-in API; starts when the bot is linked, M6).
  `db:restore` reads the encrypted copies and `--dry-run` works on an account with data.
  `backups:copy-supabase` copied the 5 real backup files (the 11 bug copies of 2026-12-22 skipped).
  `@supabase/supabase-js` removed; the app no longer uses Supabase. Migration 0004.
- 2026-12-22 M4 done: all tests green on MySQL at desktop and phone size, on the dev server and on a
  production build (`test:e2e:build`). New `pages.spec.ts` (every page: no server or browser error,
  no sideways scroll). The build needs no secrets and contains none; `VAULT_KEY` is read at runtime.
- 2026-12-22 M5a–c built: sign-in limits in the database (migration 0005), the release package, the
  GitHub build and the server scripts, rehearsed here with pretend releases and with the real
  package. Found: a correct password used to reset the count and give 5 fresh code guesses without
  end; counting with a separate read refused everyone in a burst (45 at once all read 45), so
  `last_insert_id(expr)` hands each attempt its own number. A migration's backup is taken by the
  running version (`/api/cron?do=backup`), which knows the old tables. `sharp` is left out (no page
  uses `next/image`), so a release has no compiled files.
