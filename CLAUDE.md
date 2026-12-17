# PixDesk — notes for Claude

Private, single-user freelance business OS. Full product spec: `BUILD_SPEC.md`. Build phase by phase;
show a plan and wait for "go" before each phase.

## Stack

- Next.js 15 App Router, TypeScript strict (`noUncheckedIndexedAccess` on), pnpm
- Supabase: Postgres + Auth (email/password + TOTP MFA). Drizzle ORM, migrations in `drizzle/`
- Tailwind v4 + shadcn/ui (new-york, neutral), lucide icons, next-themes
- Zod v4 for every form/API input. Vitest (unit), Playwright (e2e)
- Hosting: Railway via `Dockerfile` (Next standalone output)

## Commands

| Task                      | Command                                                           |
| ------------------------- | ----------------------------------------------------------------- |
| Dev server                | `pnpm dev`                                                        |
| Unit tests                | `pnpm test`                                                       |
| E2E tests                 | `pnpm test:e2e` (needs `.env.test.local` for signed-in tests)     |
| Types / lint              | `pnpm typecheck`, `pnpm lint`                                     |
| New migration from schema | `pnpm db:generate`                                                |
| Custom SQL migration      | `pnpm drizzle-kit generate --custom --name=<name>`                |
| Apply migrations          | `pnpm db:migrate`                                                 |
| Fill DB URLs + email      | `pnpm setup:env` (asks interactively, tests the connection)       |
| Check DB setup            | `pnpm db:check` (read-only; never prints secrets)                 |
| Create owner + defaults   | `pnpm owner:create`, or double-click `scripts/create-account.cmd` |
| Fake data                 | `pnpm db:seed` (`--reset` to replace), `pnpm db:unseed` to remove |
| E2E sign-in (one time)    | double-click `scripts/setup-e2e.cmd` (`remove-e2e.cmd` undoes it) |

## This machine (Windows)

- Node 26 at `C:\Program Files\nodejs`. PowerShell blocks `.ps1`, so the user runs **`pnpm.cmd`**, not `pnpm`.
- Claude's own shells see a private copy of `%APPDATA%`: global npm installs made there are invisible
  to the user. Install user-facing tools from the user's terminal. In Claude's shells, prepend
  `$env:APPDATA\npm;C:\Program Files\nodejs` to PATH.
- The user can't type into the app's terminal panel. For anything interactive (passwords), launch a
  separate window with a `.cmd` (see `scripts/create-account.cmd`). Hidden prompts look frozen: show `*`.
- Next `output: "standalone"` needs symlink rights; it's on only when `BUILD_STANDALONE=1` (Docker).
- Dev server for the preview pane: `.claude/launch.json` (`pixdesk-dev`, port 3000).

## Layout

- `src/app/(auth)` login, `/login/mfa`, `/setup-2fa`, `/not-allowed`
- `src/app/(app)` signed-in sections; `layout.tsx` calls `requireOwner()`
- `src/middleware.ts` routes every request by access state (see `src/lib/auth/access.ts`)
- `src/db/schema.ts` all tables; `drizzle/` migrations (`0001_auth_guard.sql` is hand-written)
- `src/lib/` time, money, allowlist, rate limit, env, i18n, phone/countries, duplicates, recurrence,
  `day.ts` (My Day/pipeline/reminder rules), `search-text.ts`, `fx.ts` (rates, fees, settle),
  `invoice.ts`, `recurring.ts` (monthly runs), `analytics.ts`; pure, unit-tested. `messages/en.ts` all UI text
- Invoice PDFs: `src/server/invoice-pdf.tsx` (@react-pdf, in `serverExternalPackages`). Fonts in
  `assets/fonts` (Noto Sans Bengali for ৳; the Dockerfile copies `assets/`). Bangla conjuncts render
  imperfectly in react-pdf: keep invoice text English.
- `src/server/` server-only data layer: `core.ts` (`action()` wrapper, `live()/owned()` owner scoping,
  `logActivity`, `UserError`), one module per area, `actions/*` are the "use server" entry points
- `src/components/` UI by area (`clients/`, `projects/`, `tasks/`, `my-day/`, `shell/`, `ui/`)
- `scripts/` CLI scripts (own DB client; never import `src/db`, which is server-only)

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
- **Raw `sql` templates:** never pass a JS `Date` (postgres-js rejects it); use Drizzle operators
  (`lt`, `gte`, …) or `.toISOString()`. Compare timestamps in SQL, not via JS Dates (µs vs ms).
- **Demo data** has `is_demo = true`; `db:unseed` removes only that.
- **UI text:** only in `messages/en.ts`. Empty states always have a CTA.

## Security decisions

- Access = allowlisted email (`ALLOWED_EMAIL`) + verified TOTP + session at `aal2`. Enforced in middleware,
  again in `requireOwner()`, and the login action refuses other emails before calling Supabase.
- Sign-ups: disabled in Supabase settings (verified `disable_signup: true`) **and** guarded by the
  `hook_allowlist_signup` Before User Created hook (enabled; reads `private.app_config.allowed_email`).
  Tested: the hook does **not** run for `auth.admin.createUser` (service role), so it only guards public
  sign-up paths. The service role key is therefore as sensitive as the DB password.
- RLS enabled on every table with `owner_id = auth.uid()` policies (defined in `schema.ts` via `pgPolicy`).
  The anon role has no table grants.
- **Drizzle connects as the DB owner and bypasses RLS.** Every query must filter by `ownerId` from `requireOwner()`.
- Login rate limit: 5 attempts / 15 min / IP (in-memory; fine for one instance).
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
