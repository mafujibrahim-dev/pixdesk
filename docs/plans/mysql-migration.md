# Plan: move PixDesk from Supabase to cPanel (MySQL)

Status: **M1 done (2026-12-20), M2 done (2026-12-22). M3 waiting for "go".** Each step gets its own go.

**Why:** the app will run on cPanel "Setup Node.js App" (Node 22) at https://crm.pixgads.com, and
that server can't reach Supabase (ports 6543 and 5432 are blocked). So the database, sign-in and
backups move onto cPanel. Railway is dropped.

**What stays the same for you:** every screen, feature and rule from Phases 0–4, money and dates
exactly as stored, the vault key, the API, webhooks, Telegram, import and export.

**What you'll notice:** one extra sign-in when the app takes over sign-in (M2; your password and
authenticator stay), search matches parts of words but no longer forgives typos (M1), and the
app's address becomes crm.pixgads.com (M6).

## The databases (checked 2026-12-20)

`pixgads_crm_dev` and `pixgads_crm_live` on MariaDB 10.11.20, both empty, user `pixgads_crm` with
all privileges on both. They default to `latin1`, which can't store Bangla or ৳: M1 switches both to
`utf8mb4`. The server's time zone is "SYSTEM", so the app sets UTC on every connection.

## Steps

| #   | Step                                                                                        | Ends with                                              |
| --- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| M1  | Schema and every query on MySQL; copy your Supabase data into `pixgads_crm_dev`             | The app on your PC runs on MySQL with all your data    |
| M2  | Own sign-in: password + authenticator code (also for the vault), no Supabase Auth           | Same password and code, checked by the app itself      |
| M3  | Backups: daily gzipped JSON to a private folder on the server; restore script on MySQL      | Back up now / download / dry-run restore all work      |
| M4  | All unit and browser tests against `pixgads_crm_dev`                                        | Same green test run as Phase 4                         |
| M5  | GitHub builds the upload package; cPanel app set up; a cron job calls /api/cron every 5 min | A test deploy at crm.pixgads.com                       |
| M6  | Final copy to `pixgads_crm_live`, checked row by row; go live; Telegram and n8n             | You use crm.pixgads.com; Supabase kept 30 days, paused |

## M1 in detail

**Schema (`src/db/schema.ts` → Drizzle `mysql-core`)**, same tables, same names:

- ids stay UUIDs (`char(36)`), made by the app, so your existing rows keep their ids.
- `owner_id` points at a new `users` table (one row, your user, same id as today). M2 adds the
  password and 2FA columns to it.
- Times: `datetime(3)` in UTC (millisecond precision, so JavaScript dates match exactly). Days stay
  `date` as `YYYY-MM-DD` text. Money stays `bigint` minor units; rates stay exact `decimal(20,10)`.
- Lists (tags, API scopes, webhook events, work days, digest days, alert kinds) become JSON columns.
- Postgres enums become MySQL `enum` columns; check constraints stay (MariaDB enforces them).
- "One running timer" (a Postgres partial unique index) becomes a stored generated column with a
  unique index: same guarantee.
- Columns that are indexed or unique and were `text` become `varchar` (MySQL can't index long text).
- Row-level security and the Supabase sign-up hook go away: they protected Supabase's public API,
  which no longer exists. Every query keeps its `ownerId` filter, as today.
- Fresh migrations in `drizzle/` (MySQL, starting at 0000, first one sets `utf8mb4`). The ten
  Postgres migrations move to `archive/drizzle-postgres/` until M6 is done, then get deleted.

**Queries** (about 25 server modules and 8 scripts):

- `RETURNING` (66 uses): MySQL has no `UPDATE … RETURNING`. New rows get their id before the
  insert; compare-and-set updates (claims, daily backup, digest, webhook leases) check "rows
  changed = 1", which is just as safe.
- "Insert unless it exists" (`ON CONFLICT DO NOTHING`, 15 uses): `ON DUPLICATE KEY UPDATE` with no
  change (not `INSERT IGNORE`, which would also hide real errors).
- Postgres SQL in 114 `sql` snippets: casts, `now() - interval`, `filter (where …)`,
  `is distinct from`, `extract(year …)`, `array_agg`, `unnest … with ordinality` (drag-to-reorder)
  and JSON operators, each rewritten for MariaDB. `FOR UPDATE SKIP LOCKED` works on MariaDB 10.6+.
- **Search** (Ctrl+K, Telegram `/paid`): Postgres fuzzy matching (`pg_trgm`) is gone. Search
  matches any part of a name, company, email, phone, title or invoice number, ranked in the app
  (whole word and starts-with first). It no longer finds "Hanah" for "Hannah" (Q1).
- Database client: `mysql2` pool (5 connections, UTC, `utf8mb4`, closes idle connections), one URL
  `DATABASE_URL`. Sign-in stays on Supabase for now (your PC can reach it) and is replaced in M2.

**Your data:** a script copies every table from Supabase into `pixgads_crm_dev` in one go, then
checks counts and every value, like the restore script does. From then on **the dev database is
your working data** (Q2): the old Supabase app is frozen as a fallback and not used for new work.
Backups keep going to Supabase Storage until M3 moves them to the server (this PC can reach it).

**Tests:** all 213 unit tests, plus new ones for the MySQL helpers (generated-column timer rule,
search ranking). Browser tests come in M4 with the new sign-in.

## M1 result (2026-12-20)

- Schema, migrations `0000`–`0002` (utf8mb4, 35 tables and 69 foreign keys, the stage-date
  triggers) applied to `pixgads_crm_dev`; `pnpm db:check` reports it.
- Every server module and script runs on MySQL. Helpers in `src/server/core.ts`: `matched()`
  (rows an UPDATE matched, for compare-and-set), `keepExisting` (insert-unless-exists),
  `insertOnce()` (a claim by unique key), `positionCase()` (drag-to-reorder), `sqlTime()` and
  `eventTime()`.
- Ctrl+K search matches parts of words (case-insensitive). Telegram `/paid` keeps its typo
  tolerance: it already loads your clients, so the pg_trgm score is worked out in the app
  (`trigramSimilarity`, tested against Postgres's own numbers).
- Your data: `pnpm db:copy-supabase` copied all 34 tables (3,452 rows, ids kept) and read every
  value back from MySQL; a second check with plain SQL on both sides (money totals, invoice
  numbers, earliest and latest times) matched too. What it read is kept in `backups/`.
  **From now on `pixgads_crm_dev` is your working data.**
- Backups now go through one portable format (`src/lib/backup-rows.ts`): ISO times, real JSON,
  exact money. `pnpm db:restore` runs on MySQL and also takes the Postgres backups from before
  (version 1). Daily backups still go to Supabase Storage until M3, because this PC can reach it.
- Found on the way: mysql2 parses JSON columns itself (MariaDB's too), so the schema's JSON type
  no longer parses again (a stored JSON string would have failed to load).

## M2 in detail (plan)

**What you'll see:** the same pages as today: email and password, then the 6-digit code (with the
authenticator picker), and the same 5-minute vault unlock. Your password and your phone's
authenticator keep working, so there's nothing to scan (Q1). You sign in once more after the
switch, because Supabase's sessions don't carry over.

**What we found (2026-12-20, read-only):** Supabase keeps your password as a standard bcrypt hash
and both authenticators ("PixDesk 2026-12-17" on your phone, "e2e" for the tests) as plain 2FA
keys. So both can move over unchanged.

**How it works**

- **Password:** checked against a bcrypt hash in `users.password_hash`. New passwords are bcrypt too
  (cost 12). Wrong email and wrong password get the same message, as today.
- **Authenticators:** a new `auth_factors` table: name, the 2FA key encrypted with `VAULT_KEY` (like
  vault secrets), and the last time step used. The app checks codes itself (the standard 30-second
  codes). A code from one step either side is accepted, so a clock a few seconds off still works
  (this PC's is about 6 s slow). A code can't be used twice.
- **Sessions:** a new `sessions` table: a random token (only its hash is stored), whether the 2FA
  step is done, the device, last use and expiry. The cookie is httpOnly, SameSite=Lax, Secure on
  https and signed. The middleware checks the signature and expiry without touching the
  database; `requireOwner()` checks the session row, so signing out works at once. A session lasts
  30 days from its last use (Q4); the step between password and code lasts 10 minutes.
- **Limits:** 5 sign-in attempts per 15 minutes per address (as today); 5 wrong codes end the
  half-finished sign-in.
- **`VAULT_KEY` becomes required:** the 2FA keys and the session signature use it. It's already in
  `.env.local`, and the live app needs it anyway. `pnpm vault:rotate` re-encrypts the 2FA keys too.
- **Not backed up, not in Trash:** sessions and authenticators. Removing one takes effect at once,
  which is what you want for sign-in data.
- **Supabase after M2:** only the backup files (until M3). `@supabase/ssr`, the browser Supabase
  client and the sign-up hook go away.

**Moving your sign-in:** `pnpm auth:copy-supabase` (once; it only reads Supabase) copies the password
hash and both authenticators with their names, so `.env.test.local` keeps working too.

**Without the Supabase dashboard**

- **Settings → Security** (Q3): change your password; your authenticators (add one with a QR code,
  rename, remove; one always stays); the devices signed in, with "Sign out other devices".
- **Forgot your password:** double-click `scripts\create-account.cmd`; it sets a new one (typed
  twice, shown as `*`).
- **Lost your phone:** double-click `scripts\reset-2fa.cmd`; it removes the authenticators, and the
  next sign-in shows a new QR code. After go-live, both scripts need cPanel → Remote MySQL to let
  your PC in for a moment. (One-time recovery codes aren't included; say if you want them.)

**Scripts:** they find you in the `users` table instead of Supabase. `setup-e2e.cmd` and
`remove-e2e.cmd` add or remove the "e2e" authenticator in MySQL. `owner:create` sets the password
itself.

**Slices:** M2a tables and the pure parts (codes, passwords, signed cookie, access rules) with unit
tests · M2b sign-in, 2FA, sign-out, middleware, vault unlock · M2c the copy and recovery scripts,
e2e setup · M2d Settings → Security · M2e full test run, docs, Supabase Auth packages removed.

**Tests:** codes against the published RFC 6238 values and otplib; bcrypt against a known hash; a
changed, expired or other person's cookie refused; a used code refused; access states; limits.
All 9 browser tests run unchanged (the sign-in pages look the same), plus new ones: a wrong code
is refused, and signing out ends the session. None of them changes your password or signs out
your other devices.

**M2 result (2026-12-22):** built as planned, on the recommendations. `auth:copy-supabase` copied
your bcrypt password hash and both authenticators ("PixDesk 2026-12-17", "e2e"), each read back and
compared before committing. Same password, same codes. Migration `0003` (users.password_hash,
`auth_factors`, `sessions`). Settings → Security, `reset-2fa.cmd`, `create-account.cmd` for a new
password. `@supabase/ssr` is gone; Supabase is left only for the backup files (M3). Tests: 238
unit, 11 desktop browser tests (two new: a wrong code is refused; a signed-out cookie is dead
everywhere). A production build passes (the middleware runs on the edge runtime).

The sign-in steps are plain forms posting to `/auth/login` and `/auth/code` (one page load per
step). As server actions they left Next's router stuck for the click right after signing in.

Found on the way: since M1 the daily backup's pruning used OFFSET without LIMIT, which MySQL
refuses. Each failure reset the day's claim, so every page load took another backup (11 on
2026-12-22, all complete; the newest-30 rule will age them out). Fixed, and pruning can no longer
undo a finished backup.

**M2 questions** (answered: all as recommended)

1. **Keep your password and authenticator** (copied from Supabase)? _(Recommended: yes. Nothing to
   scan, and the test setup keeps working. The alternative is a new password and a new QR code.)_
2. **Two small packages:** `bcryptjs` (passwords; your current hash is bcrypt) and `qrcode` (the QR
   picture when you add an authenticator). Both are free, plain JavaScript (nothing to compile,
   fine on cPanel). _(Recommended: yes. Without `qrcode` you'd type the setup key into your
   authenticator app by hand.)_
3. **Settings → Security page** (password, authenticators, devices)? _(Recommended: yes. It replaces
   what you'd otherwise do in the Supabase dashboard.)_
4. **How long you stay signed in:** 30 days from the last use on each device (with Supabase today:
   until you sign out). _(Recommended: 30 days.)_

## Questions

1. **Search without typo forgiveness** (part-of-word matching, ranked): fine? _(Recommended: yes.
   Fuzzy search needs a search engine; for one person's data, part-of-word matching is enough.)_
2. **Working data during the move:** from M1 your data lives in `pixgads_crm_dev`; at M6 it's
   copied to `pixgads_crm_live` and checked. _(Recommended: yes. The alternative, copying from
   Supabase again at M6, would lose anything you add in between.)_
3. **Deploy route (M5):** GitHub builds the package; then either you upload the zip in cPanel File
   Manager each time, or GitHub uploads it by FTP and restarts the app (needs an FTP account's
   details saved as GitHub secrets, by you). _(Recommended: FTP from GitHub, so a push is a deploy;
   decide at M5.)_
4. **Supabase after go-live:** keep the project paused for 30 days as a fallback, then delete it.
   _(Recommended: yes.)_

## What you'll need to do

- Before M1: Settings → Data → **Download backup (JSON)** and keep the file.
- M2: sign in once after the switch. Nothing to scan if you keep your authenticator (M2 Q1).
- M5: create the Node.js app in cPanel and, if you choose FTP, an FTP account (details as GitHub
  secrets); tell me the cPanel memory limit (Resource Usage).
- M6: re-link Telegram, point n8n at the new address, then remove the `103.237.%` Remote MySQL
  access host in cPanel.
- Railway: delete the service if you created one.
