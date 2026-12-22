# Plan: move PixDesk from Supabase to cPanel (MySQL)

Status: **M1 done (2026-12-20), M2, M3 and M4 done (2026-12-22). M5: M5a–c built and rehearsed (2026-12-22); next M5d, the cPanel steps in [docs/deploy.md](../deploy.md).** Each step gets its own go.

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

## M3 in detail (plan)

**What you'll see:** Settings → Data works as today (the list of backups, **Back up now**,
**Download**, CSV and JSON export), but the files sit in a private folder on the server instead of
Supabase Storage. After M3 the app doesn't use Supabase at all.

**Today (checked 2026-12-22):** 16 backup files in Supabase Storage, 2.7 MB in all. The newest are
about 200 KB each, so keeping 30 takes about 6 MB on the server (the account is at 91%: fine).
11 of today's files are the extra copies from the bug fixed in M2.

**How it works**

- **Where:** a folder set by `BACKUP_DIR`. On the server: `/home/<cPanel user>/pixdesk-backups`,
  outside the website folder (nobody can open it from a browser) and outside the app folder (a
  deploy never touches it) (Q2). On your PC: `backups/app` in the project (already git-ignored).
- **Files:** `<owner id>/<time>-<auto|manual>.json.gz`, the same gzipped JSON as now. Each is
  written to a temporary name and then renamed, so a half-written file never counts. The folder is
  readable only by your cPanel user.
- **Daily backup and Back up now:** unchanged (first visit of each Dhaka day, the scheduler, and
  the cron call from M5).
- **Keeping:** the newest 30, plus the first backup of each month for 12 months (Q3), so you can
  still go back after Trash's 30 days. About 42 files, around 9 MB.
- **Download:** a signed-in page streams the file; the path is checked so it can only be one of
  your own files.
- **Off-site copy** (Q1): the server's folder protects against mistakes in the app (a bad import,
  something deleted), not against losing the hosting account. Once a week, the Telegram bot sends
  you the newest backup as a file, encrypted with `VAULT_KEY` (AES-256-GCM), so Telegram can't read
  it. `pnpm db:restore` decrypts it. This starts once the bot is linked to your chat (M6).
- **Old files from Supabase** (Q4): `pnpm backups:copy-supabase` copies them into the folder once,
  each checked after copying (except today's 11 extra copies), so the history carries on.
- **Restore:** `pnpm db:restore` already runs on MySQL. New: `--dry-run` works on an account that
  has data too (everything happens in one transaction that is always rolled back). Until now it
  told you to use `--dry-run` and then refused it. On the live site there's no terminal, so a
  restore runs from your PC against the live database (cPanel → Remote MySQL lets this PC in for
  a moment).
- **Supabase is removed from the app:** `@supabase/supabase-js`, `NEXT_PUBLIC_SUPABASE_URL` and
  `SUPABASE_SERVICE_ROLE_KEY` go. Only the two one-time copy scripts keep `SUPABASE_DATABASE_URL`
  until Supabase is deleted (30 days after go-live).
- **M6 note:** the `backups` list is left out of the dev → live copy (its files are on your PC).

**Tests:** unit tests for the file names, the path check (nothing outside the folder), which files
are kept, and the encrypted copy (round trip, and a changed byte is refused). A browser test: Back
up now → it's listed → Download → the file opens as a PixDesk backup. A dry-run restore of a fresh
backup into the dev database (rolled back).

**M3 result (2026-12-22):** built as planned, on the recommendations.

- Backups are files in `BACKUP_DIR` (on your PC: `backups/app`, git-ignored), written whole or
  not at all, readable only by you. Kept: the newest 30 plus the first of each month for a year.
  Settings → Data is unchanged, and marks a backup whose file isn't on this machine.
- `backups:copy-supabase` copied your 5 real backup files from Supabase Storage, each checked
  (size, and it unzips to a PixDesk backup). The 11 bug copies of 2026-12-22 were left out and
  their rows removed.
- The weekly off-site copy works end to end against a stand-in Telegram server: the scheduler
  sent `pixdesk-backup-2026-12-22.json.gz.enc` on its own, didn't send it twice, and a dry-run
  restore of the received file matched every value. On your PC the bot isn't linked, so nothing is
  sent until M6. Settings → Telegram has **Send a backup copy now** and shows the last date.
- `db:restore --dry-run` now works on an account with data; plain and encrypted backups both
  passed it against the dev database (3,625 rows, rolled back).
- The app no longer uses Supabase (`@supabase/supabase-js` and its two settings are gone). Only the
  one-time copy scripts still read it, until the project is deleted.
- Tests: unit tests for names, the path check, the keep rule and the encryption; a browser test
  for Back up now → listed → download (its backup is removed again after the run).

**M3 questions** (answered: all as recommended)

1. **Off-site copy:** weekly, through the Telegram bot, encrypted with `VAULT_KEY`? _(Recommended:
   yes. It uses what's already built and costs nothing. Without it, a lost hosting account loses
   the backups too. The alternatives: download one from Settings → Data now and then yourself, or
   rely on your host's own account backups, if cPanel shows JetBackup.)_
2. **Folder on the server:** `/home/<cPanel user>/pixdesk-backups`? _(Recommended: yes. Outside the
   website and the app folder. We'll set the exact path in M5.)_
3. **Keep monthly backups too** (the first of each month, for 12 months)? _(Recommended: yes.
   About 3 MB more.)_
4. **Copy the old Supabase backups**, without today's 11 extra copies? _(Recommended: yes, so Settings
   → Data keeps showing your history.)_

## M4 result (2026-12-22)

All tests pass against `pixgads_crm_dev`: 245 unit tests, and the browser tests at desktop and
phone size, on the dev server and on a production build.

- **New: every page is opened at both sizes** (25 pages plus a client, a project and an invoice).
  It fails on a server error, a browser error or a page wider than the screen; planted faults
  proved it notices. Before this, only 3 tests ran at phone size.
- **New: `pnpm test:e2e:build`** tests a production build, the way the live site runs. The webhook
  test is skipped there, because a built app sends webhooks only to public https addresses and
  the test's receiver is on this PC; it runs in `pnpm test:e2e`.
- **Checked early for M5:** the app builds with no secrets set, none of the secrets end up in the
  build, and sign-in works in it (the keys are read when the server starts).
- **Tests are faster:** later tests reuse the run's first sign-in, and a failed sign-in stops at
  once. Desktop 3.5 minutes instead of 7.5, phone size 40 seconds.
- Nothing in the app had to change. A tap on the phone menu in the first moment after a page
  appears does nothing until its JavaScript is there: 0.02–0.1 s, about 0.25 s on a slow phone.

## M5 in detail (plan)

**What you get:** PixDesk running at https://crm.pixgads.com, with a button in GitHub that puts a new
version online. It's a test deploy: you can sign in and use it, and M6 makes it the real one.

**Checked on 2026-12-22**

- crm.pixgads.com points at the cPanel server and has a valid https certificate. It shows a folder
  listing with one leftover file, `dbtest.php` (our port test from 19 December): delete it.
- The app is about 47 MB. 19 MB of that is `sharp`, an image library PixDesk never uses. Without it
  the package has no machine-specific files left (measured in M5b: 62 MB unpacked, 14 MB packed).
- Memory: 270 MB after starting, 356 MB after opening every page and making a PDF (measured on
  Windows; Linux will differ somewhat). The hosting limit should be at least 512 MB, better 1 GB.
- The build needs no secrets and contains none (M4), so GitHub never gets your keys.
- LiteSpeed restarts an app when its `tmp/restart.txt` changes, and writes its errors to `stderr.log`.

**First: safe on a public address (M5a)**

- **Sign-in limit.** Today's "5 attempts per 15 minutes" is counted in the app's memory and per
  visitor address. That's fine on your PC, but on the server the count would restart with the app,
  and a visitor can fake the address header we read. It moves to the database, with an overall cap
  that doesn't depend on the address. The vault's code limit moves too. (Your password and the
  one-time code still stand behind it.)
- The unused image library and the Railway leftovers go (`railway.json`, its script, the Dockerfile).
- A small version file shows which release is live.

**How a release works**

1. You press **Run workflow** in GitHub (Q2). It runs the unit tests, builds on Linux, starts the
   built app there and checks that the sign-in page answers. Only then does it pack one file with
   a checksum.
2. GitHub uploads that file over encrypted FTP into a folder that only receives files (Q3).
3. A cron job on the server runs every 5 minutes. It checks the checksum, unpacks the release
   next to the current one, saves a backup if the database needs changes and applies them (Q4),
   switches over and restarts the app. If a step fails, the current version stays online.
4. GitHub waits until the site reports the new version, and shows failure if it doesn't.

The last 3 releases stay (about 190 MB; one is 62 MB unpacked, 14 MB to upload); going back is one small file in the cPanel File Manager.
The same cron job calls `/api/cron`, so reminders, retainers and backups keep running while nobody
has PixDesk open: the server may stop an idle app.

**Folders on the server** (all outside the website folder)

| Folder                                 | What's in it                                         |
| -------------------------------------- | ---------------------------------------------------- |
| `/home/<cPanel user>/pixdesk`          | Startup file, deploy script, releases, settings file |
| `/home/<cPanel user>/pixdesk/incoming` | Where uploads land; the FTP account sees only this   |
| `/home/<cPanel user>/pixdesk-backups`  | `BACKUP_DIR`: a deploy never touches it              |

**Settings and keys:** `pnpm live:env` writes one settings file on your PC without showing its
contents (database address, `VAULT_KEY`, your email, a new cron secret, the backup folder). You
upload it in File Manager, readable only by your cPanel user, and delete the copy on your PC. The
`VAULT_KEY` is the same as today: your vault and sign-in codes are encrypted with it.

**Your part, with exact clicks from me when we get there**

1. Tell me two numbers from cPanel: the memory limit (Resource Usage) and the free disk space.
2. File Manager: upload the starter package and the settings file; delete `dbtest.php`.
3. Setup Node.js App: create the app (Node 22, Production, crm.pixgads.com, startup file `app.js`).
4. Cron Jobs: add one line that I give you.
5. The first release goes in by hand, so we see it work before adding any automation.
6. Then create the FTP account for `incoming` and save its details as GitHub secrets.

I don't create accounts or type passwords for you: steps 3, 4 and 6 are yours.

**Order:** M5a safety and clean-up · M5b package and GitHub build (needs nothing from you) · M5c
server scripts and the settings file, rehearsed on this PC · M5d your cPanel steps and the first
release by hand · M5e upload from GitHub, a second release and a test of going back · M5f checks.

**Checks at the real address (M5f):** sign-in with your phone; every page at desktop and phone size;
wrong passwords are stopped, also with faked addresses; the cron job runs after the app was idle;
a backup lands in the folder; the API, a lead link and the calendar feed over https; memory use.

**Not certain until we try it on your server:** how soon a restart takes effect, how long an idle app
keeps running, how many copies the server starts, and whether the host lets GitHub's computers in
by FTP. If FTP is blocked, you upload the same file in File Manager; the rest stays the same.

**M5 answers (2026-12-22):** all four as recommended. What changed while building: the server files come
as one zip (`pnpm live:env`), and the first release comes from the GitHub build as a download.

**M5 questions**

1. **Which database during the test?** _(Recommended: `pixgads_crm_dev`, the one you use now, so you see
   your real data and can compare. Your PC and the site can run side by side: each background job
   is claimed in the database, so nothing happens twice. It does mean your data is reachable at
   the public address, behind your password and code, from M5 on. The alternative is the empty
   live database with a fresh account.)_
2. **When does a new version go online?** _(Recommended: only when you press the button in GitHub. The
   alternative, after every push, can surprise you in the middle of work.)_
3. **How does it get to the server?** _(Recommended: a separate FTP account that can only see
   `incoming`. The alternative: you upload each release yourself in File Manager.)_
4. **Database changes during a release:** automatic, after a backup? _(Recommended: yes. After go-live
   your PC can no longer reach the live database, and cPanel has no terminal.)_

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
- M3: nothing. (The off-site copy starts in M6, once the bot is linked.)
- M5: tell me the memory limit and free disk space; upload two files; create the Node.js app, one
  cron job and an FTP account; save the FTP details as GitHub secrets (details in M5).
- M6: re-link Telegram, point n8n at the new address, then remove the `103.237.%` Remote MySQL
  access host in cPanel.
- Railway: delete the service if you created one.
