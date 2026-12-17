# Phase 3 plan: Delivery

Status: **draft for review**. No code until "go".

Scope from the spec: time tracking, effective hourly rate, revision tracking + bill extra revision,
project templates, calendar view, deadline reminders, access vault (encrypted), data export/backup.
Also picked up from Phase 2: billable hours on the dashboard, invoicing from time entries, and the
analytics left as "coming in Phase 3" (hourly rate by client and service, capacity).

The spec gives Phase 3 no acceptance line, so I propose these (each one gets a test):

1. **One timer at a time.** Starting a timer stops the running one; a reload or a second tab never
   loses or doubles time.
2. **Effective hourly rate = project value ÷ hours logged**, in the project's currency, and the
   analytics version uses each payment's stored rate (as in Phase 2).
3. **Revisions:** "3 included, 2 used" is right, the last included one warns, and "Bill extra revision"
   adds exactly one line to an invoice, once.
4. **Deadline reminders** arrive 1 day before, on the day and when overdue, in Dhaka time, once each.
5. **Vault secrets are never stored or logged in plain text**, and revealing one needs a fresh 2FA code.
6. **Export → restore round trip:** a backup restored into an empty database gives back the same rows.

---

## 1. Build order (7 slices, each ends clickable, tested and committed)

| #   | Slice                                                                                                                  | You can click through                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 3a  | **Time tracking**: header timer, manual entries, billable flag, Time page, dashboard "hours this week"                 | Start a timer on a task, stop it, see it on the project   |
| 3b  | **Hourly rate + invoicing time**: effective rate on projects, analytics by client/service, capacity, invoice from time | Bill a week of hours on one invoice                       |
| 3c  | **Revisions**: log revisions, "3 included, 2 used", last-one warning, bill extra revision                              | Log a 4th revision and bill it                            |
| 3d  | **Project templates**: Settings → Templates, new project from a template, save a project as a template                 | New "GTM + GA4 setup" project with its tasks in one click |
| 3e  | **Calendar + deadline reminders**: month/week/agenda views, deadline reminders in the bell                             | See this month's deadlines, follow-ups and invoices due   |
| 3f  | **Access vault**: per-client platform access, encrypted secrets, reveal with a 2FA code                                | Save a Stape API key, reveal it with a code               |
| 3g  | **Export and backup**: ZIP of CSVs, JSON backup, daily automatic backup, restore script, e2e test                      | Download everything; see last night's backup              |

## 2. Features in detail

### 3a Time tracking

- **Header timer** (replaces "No timer running"): pick a project and optionally a task, start; the
  header shows the running clock on every page. Stop asks nothing; add a note later if you want.
- **One running timer.** It lives in the database (an entry with no end time), so it survives reloads,
  other tabs and your phone. Starting a new one stops the old one at that moment.
- **Start from anywhere:** a ▶ button on task rows, project pages and My Day; `S` starts/stops.
  Quick add gets "Log time".
- **Manual entries:** date, start–end or a duration ("1h 30m", "90m", "1.5"), note, billable on/off
  (default from the project: off for personal tasks, on otherwise).
- **Forgotten timers:** one running over 10 hours shows a warning in the bell and on the timer, with
  "Stop at…" to set the real end time.
- **Time page** (`/time`, in the sidebar under Projects): this week by day, filter by client/project,
  billable vs non-billable totals, edit/delete (Trash as usual).
- **Dashboard card:** billable hours this week (Sun–Thu work week, Dhaka days), as the spec asks.
- Stored in whole seconds; an entry crossing midnight counts on the day it started.

### 3b Effective hourly rate, capacity and invoicing time

- **Effective hourly rate** on every project page and card:
  - Fixed price: project value ÷ hours logged ("$500 ÷ 12.5 h = $40/h").
  - Hourly: your rate, plus billed vs unbilled hours.
  - Retainer: this month's retainer ÷ this month's hours.
  - Also "received so far ÷ hours", from stored net payments in ৳ (what you really earned per hour).
- **Analytics**, replacing the Phase 3 placeholders:
  - Effective hourly rate by client and by service type (net received ÷ hours, ৳ or reporting
    currency, stored rates only).
  - **Capacity:** hours logged vs available this month. Available = your work days × hours per day
    (Settings, see Q1), minus nothing else for now.
- **Invoice from time:** on a project (or the invoice form), "Add unbilled time" makes one line per
  task (or one line in total, your choice) at the project's hourly rate. Those entries are then marked
  billed and linked to the line, so they can't be billed twice. Deleting the line or voiding the
  invoice frees them again.

### 3c Revisions

- **Log a revision** on a project: description, date, "counts against included" (on by default; off
  for your own mistakes). A project update of type "Revision request" offers to log one too.
- Project page and card: **"3 included, 2 used"**. The last included one shows a warning; past the
  limit it shows "1 extra".
- **Bill extra revision:** one click on an extra revision adds a line ("Extra revision: …") at the
  project's **extra revision price** (new project field, see Q2) to the client's open draft invoice in
  the project's currency, or makes a new draft if there is none. The revision then shows "Billed on
  PIX-2027-004" and can't be billed again.

### 3d Project templates

- **Settings → Templates:** name, service type, pricing type, price + currency, revisions included,
  extra revision price, tasks (each with priority and "due N days after start"), checklist.
- **New project → From template** fills the form; saving creates the project with all its tasks and
  checklist, due dates counted from the start date (skipping non-work days).
- **Save as template** on any project copies its current tasks and checklist.
- Seeded with three editable starters from the spec: "GTM + GA4 setup", "Meta CAPI server-side",
  "Google Ads audit" (my guesses at tasks and prices, see Q6).

### 3e Calendar and deadline reminders

- **Calendar page** (currently empty): month grid, week list and agenda (the default on phones).
  Shows project deadlines, tasks due, follow-ups, project payment due dates, invoice due dates and
  retainer runs, each with its own icon and colour plus a label (never colour alone). Filters for each
  kind. Days are Dhaka days; non-work days are shaded.
- Click an item to open it. **No drag to reschedule** in this phase (Q7).
- **Deadline reminders** in the bell, through the existing page-load sync and dedupe keys:
  1 day before (next work day before, if that falls on a weekend), on the day, and when overdue.
  Moving the deadline makes fresh reminders. Telegram copies of these come in Phase 4.

### 3f Access vault

- **Client page → Access tab:** platform (GTM, GA4, Google Ads, Meta BM, Shopify, Stape, Hosting,
  Other), account or container ID, access level, granted on, revoked on, notes, and an optional
  **secret** (password, API key).
- **Encryption:** secrets and notes are encrypted in the app with AES-256-GCM before they reach the
  database, using `VAULT_KEY` from env (Node's built-in crypto, no new package). The database, its
  backups and exports only ever hold ciphertext. Each value has its own random nonce, and the key
  version is stored so the key can be rotated (`pnpm vault:rotate`).
- **Reveal:** "Reveal" asks for a code from your authenticator; Supabase checks it. The vault then
  stays unlocked for 5 minutes (Q3), and revealed values hide again after 30 seconds. Copy button.
- Every reveal is in the activity log ("Vault: revealed Stape API key for Acme"), never the value.
- Revoked access stays listed (greyed) so you know what you once had; a filter shows current only.
- **You must keep `VAULT_KEY` safe** (password manager + Railway). Without it the secrets can't be read
  by anyone, including you. `pnpm setup:env` will generate it.

### 3g Export, backup and restore

- **Settings → Data:**
  - **Download CSVs (ZIP):** one CSV per table (clients, projects, tasks, payments, invoices, time…),
    money as decimal text with its currency, dates in Dhaka time. Vault secrets are left out.
  - **Download JSON backup:** every row of yours, exactly as stored (vault as ciphertext), with the
    schema version. This is the file restore uses.
- **Daily automatic backup** (the spec's "daily automated DB backup"): once a day, the page-load sync
  writes the JSON backup, gzipped, to a **private Supabase Storage bucket** (free plan: 1 GB) and keeps
  the last 30. Settings → Data lists them with "Download". No scheduler or new service needed; it runs
  the first time you open the app each day (Q5).
- **Restore** is a script, not a button, because it replaces data: `pnpm db:restore <file>` restores
  into an **empty** account, or with `--replace` (asks you to type the account email, and takes a fresh
  backup first) replaces everything. Steps written up in the README, including the full
  `pg_dump`/`psql` route.
- New dependency: **fflate** (MIT, small) for ZIP and gzip.

## 3. Database changes (one migration, `0004_phase3`)

| Table / column                        | What                                                                                                                                                                                         |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `time_entries`                        | project (nullable for personal tasks), task, started_at, ended_at (null = running), seconds, note, billable, invoice_item_id, is_demo; **partial unique index: one running entry per owner** |
| `revisions`                           | project, requested_on, description, counts_against_included, invoice_item_id, is_demo                                                                                                        |
| `project_templates`                   | name, service_type, pricing_type, value + currency, revisions_included, extra revision price, tasks and checklist as validated JSON                                                          |
| `vault_entries`                       | client, platform, account_ref, access_level, granted_on, revoked_on, secret and notes ciphertext, key_version                                                                                |
| `backups`                             | taken_at, storage path, size, row counts (the files themselves are in Storage)                                                                                                               |
| `projects.extra_revision_price_minor` | price of one extra revision, in the project's currency                                                                                                                                       |
| `settings.hours_per_day`              | for capacity (default from Q1)                                                                                                                                                               |
| `settings.backup_taken_on`            | the Dhaka day of the last automatic backup                                                                                                                                                   |

All with `owner_id`, RLS policies, soft delete and the usual `deleted_at` filters, like every table.
Non-destructive: only new tables and new nullable/defaulted columns.

## 4. New dependencies (free)

`fflate` (MIT). Everything else uses what's installed (Node crypto, Supabase Storage, recharts).
No paid services. Supabase Storage is included in the free plan.

## 5. Tests

- **Vitest, logic:** duration parsing ("1h 30m", "1.5", "90m"); week totals around Dhaka midnight;
  effective rate per pricing type; capacity with Sun–Thu; revision counts and the warning; template
  due dates skipping non-work days; deadline reminder days (including the day before a weekend);
  calendar month grid; CSV escaping; vault encrypt/decrypt, wrong key fails, nonce never reused,
  rotation; backup → restore round trip on the pure transform.
- **DB-level checks (scratch script, rolled back):** the one-running-timer index rejects a second
  timer; billed time entries can't be billed twice.
- **Playwright:** start the timer on a task, reload, stop, see the hours on the project; log
  revisions past the limit and bill one onto a draft invoice; open the calendar and find the test
  project's deadline; export the ZIP. Cleans up after itself, as before.

## 6. Questions for you

1. **Hours per day for capacity.** _(Recommended: 6 hours × your Sun–Thu work days = 30 h a week;
   editable in Settings.)_
2. **Extra revision price.** A per-project price, filled from the template, that "Bill extra revision"
   uses? _(Recommended: yes; default empty, so the first time it asks you for the price.)_
3. **Vault reveal.** A 2FA code for every reveal, or once and unlocked for 5 minutes?
   _(Recommended: once per 5 minutes; each value still hides after 30 seconds.)_
4. **Invoicing time:** bill exact minutes, or round each line up to the next 15 minutes?
   _(Recommended: exact, shown as hours with 2 decimals; rounding is a setting later if you need it.)_
5. **Daily backup in Supabase Storage**, taken when you first open the app each day, last 30 kept?
   _(Recommended: yes. It's in the same Supabase project as the database, so also download a JSON
   backup to your PC now and then; the README will say so.)_
6. **Templates:** give me your real tasks and prices for "GTM + GA4 setup", "Meta CAPI server-side" and
   "Google Ads audit", or should I seed my guesses for you to edit? _(Recommended: my guesses now; edit
   them in Settings → Templates.)_
7. **Calendar drag to reschedule** is not in the spec. _(Recommended: not now; click to open and change
   the date. Easy to add later.)_

## 7. What you'll need to do

- Answer the questions above.
- After 3f: copy the new `VAULT_KEY` from `.env.local` into your password manager (and into Railway
  when you deploy). I'll never print it.
- Click through each slice when I say it's ready. No new accounts or paid services.
