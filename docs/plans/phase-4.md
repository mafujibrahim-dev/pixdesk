# Phase 4 plan: Automation

Status: **built** (4a–4f, approved with the recommended answers on 2026-12-19). 4g (live deploy,
real Telegram bot, n8n run) waits for the hosting choice: Railway or cPanel "Setup Node.js App".

Scope from the spec: REST API + API keys, HMAC-signed outgoing webhooks, incoming lead webhook,
Telegram bot + daily digest, CSV import, PWA. Optional in the spec: Google Calendar one-way sync.
Also picked up from earlier phases: a real scheduler (reminders, retainers and backups today only
run when you open a page), and Telegram copies of the bell's reminders.

Spec acceptance: **an n8n workflow can receive `payment.received` and create a task through the
API.** n8n runs on Railway and can't reach `localhost`, so this needs PixDesk deployed (Q1). I also
propose these (each gets a test):

1. **API keys:** a missing, wrong, revoked or out-of-scope key gets 401/403; only a hash is stored;
   the key is shown once.
2. **Webhooks:** the signature checks out with the documented recipe; each event is sent once per
   endpoint; a failed delivery retries with backoff and can be resent by hand.
3. **Lead webhook:** a form post creates a lead; the same email again adds a note to that client
   instead of making a duplicate.
4. **Telegram:** the digest arrives once a day at 9:00 Dhaka; messages from any other chat are
   ignored; `/paid` asks you to confirm before it logs anything.
5. **CSV import:** a PixDesk CSV export imports back; bad rows are listed and skipped; "Undo import"
   removes exactly that import.
6. **PWA:** installable on Android and desktop Chrome (and "Add to Home Screen" on iPhone); offline
   shows a plain page that holds none of your data.

---

## 1. Build order (7 slices, each ends clickable, tested and committed)

| #   | Slice                                                                                         | You can click through                                  |
| --- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 4a  | **API keys + REST API**: Settings → API, scoped keys, `/api/v1` for 5 resources, examples     | Make a key, `curl` your clients, create a task         |
| 4b  | **Scheduler + outgoing webhooks**: background ticker, signed events, retries, delivery log    | Add a webhook.site URL, mark an invoice paid, see it   |
| 4c  | **Incoming lead webhook + calendar feed**: token URLs for forms/n8n, ICS feed for Google Cal. | Post a test lead; subscribe to the feed in Google Cal. |
| 4d  | **Telegram bot**: link your chat, 9:00 digest, instant alerts, `/task /lead /paid /today`     | `/task Send audit to Acme` lands in My Day             |
| 4e  | **CSV import**: clients, projects, payments; column mapping, preview, undo                    | Import a clients CSV, fix two bad rows, undo           |
| 4f  | **PWA**: manifest, icons, service worker, offline page, install button                        | Install PixDesk on your phone                          |
| 4g  | **Deploy + acceptance**: Railway service, Telegram webhook, n8n workflow, e2e, docs           | n8n gets `payment.received` and creates a task (live)  |

## 2. Features in detail

### 4a API keys and REST API

- **Settings → API:** create a key with a name, scopes and an optional expiry. The full key
  (`pdk_` + 32 random bytes) is shown **once**; the database keeps only its SHA-256 hash and the first
  8 characters so you can tell keys apart. Revoke any time; "last used" shown per key.
- **Scopes** per resource, read or write: `clients`, `projects`, `tasks`, `payments`, `invoices`
  (e.g. n8n gets `tasks:write`, `payments:read`). Write implies read.
- **Endpoints** under `/api/v1`, JSON, `Authorization: Bearer pdk_…`:
  - `clients`, `projects`, `tasks`: list (filters, cursor pages), get, create, update (PATCH), delete
    (to Trash, as in the app).
  - `payments`: list, get, create (same fee and FX rules as the form: the day's rate is fetched and
    stored, or pass your own), delete.
  - `invoices`: list, get, create draft, mark sent, void, and `GET /invoices/:id/pdf`.
  - Money in and out as `{ "amount": "500.00", "currency": "USD" }` (decimal text, never floats);
    dates as `YYYY-MM-DD` (Dhaka days), times as ISO UTC.
- **Same rules as the app:** every request goes through the same server functions and Zod schemas
  (owner-scoped, soft delete, activity log); the log says "via API: n8n".
- **Out of reach for keys:** vault, settings, export/backup, API keys, webhooks.
- **Limits:** 120 requests a minute per key (in memory; fine for one instance). Errors are
  `{ "error": { "code", "message", "fields" } }`.
- **Docs:** the Settings → API page lists every endpoint with a copy-ready `curl` example; plus
  `/api/v1/openapi.json` so n8n's HTTP node (or anything else) can read it.

### 4b Scheduler and outgoing webhooks

- **Scheduler.** A ticker inside the app server (started from Next's `instrumentation.ts`) runs every
  minute: reminders, retainers, repeating expenses, daily backup, webhook retries, the Telegram
  digest, `task.overdue`. Each job already claims its work by compare-and-set, so two servers (your
  PC running `pnpm dev` and Railway) never double anything. A protected `/api/cron` endpoint
  (`CRON_SECRET`) runs the same tick, as a backup you can call from n8n or Railway cron (Q2).
  Settings shows "Last run: 2 min ago". The page-load sync stays as it is.
- **Settings → Webhooks:** add an endpoint (name, https URL, events), a signing secret generated and
  shown with a copy button (stored encrypted with `VAULT_KEY`, like the vault). "Send test event".
- **Events** (from the spec): `client.created`, `client.stage_changed`, `project.status_changed`,
  `task.completed`, `task.overdue`, `invoice.sent`, `invoice.paid`, `payment.received`.
  Payload: `{ id, type, created_at, data: { …the object as the API returns it, plus "previous" for
changes } }`.
- **Signing:** header `PixDesk-Signature: t=<unix time>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`,
  plus `PixDesk-Event` and `PixDesk-Delivery` (use it to ignore repeats). The README and the settings
  page show the n8n Code-node snippet that checks it (reject if older than 5 minutes).
- **Reliable delivery (outbox):** the event row is written in the **same transaction** as the change,
  so an event can't be lost or sent for a change that rolled back. It's sent right after the save;
  failures retry after 1 min, 5 min, 30 min, 2 h and 12 h, then stop as "failed".
- **Delivery log** per endpoint: time, event, response code, attempts, "Resend". Kept 30 days.
  An endpoint failing for 24 h shows in the bell (and Telegram) and is paused, not deleted.
- `task.overdue` fires once per task per due date; moving the due date can fire it again later.
- Webhook URLs must be `https://` (plain `http://localhost` allowed only in development).

### 4c Incoming lead webhook and calendar feed

- **Settings → Integrations → Lead inbox:** make a link per source, e.g. "Website form" and
  "Calendly", each with its own secret URL `/api/hooks/lead/<token>` and a default lead source. The
  token is shown once, stored hashed, revocable. Secret URL (not a header) because website forms and
  Calendly can't add headers.
- **Accepts** JSON or a normal form post: `name`, `email`, `phone`, `company`, `website`, `country`,
  `message`, `source`; Calendly's booking payload is recognised (invitee name, email, answers to its
  questions, event time → follow-up). Unknown fields go into the first note, so nothing is lost.
- **Duplicates:** the same email, phone or company as an existing client adds a note there ("New
  enquiry via Website form: …") instead of a second client. Otherwise a **New lead** with a follow-up
  today, a bell (and Telegram) alert, and `client.created` for your webhooks.
- **Abuse guards:** 20 posts an hour per link, a hidden honeypot field for HTML forms, 10 KB limit,
  and a ready-made HTML form snippet for pixgads.com.
- **Calendar feed (instead of Google Calendar sync, Q6):** a secret `.ics` URL with deadlines,
  follow-ups, tasks due and invoices due. Google Calendar → "From URL" subscribes to it; no Google
  account access or Google Cloud project needed. One-way, as the spec says; Google refreshes it every
  few hours.

### 4d Telegram bot

- **Setup:** you make a bot with @BotFather (free) and put its token in env with
  `pnpm telegram:init` (hidden prompt in its own window, like the other setup scripts). Settings →
  Telegram shows a one-time code; you send `/start <code>` to your bot and that chat is linked.
  **Messages from any other chat are ignored** (it only replies "This is a private bot").
- **Daily digest at 9:00 Dhaka** (time and days editable, Q3): today's tasks, overdue tasks,
  follow-ups due, deadlines this week, money due (unpaid invoices, overdue ones first, totals in ৳),
  running timer. Sent once per day (claimed by compare-and-set). Short, with links into the app.
- **Instant alerts** (Q4): high/urgent task due today, deadline today/overdue, invoice overdue, new
  lead from the inbox, forgotten timer, failing webhook. Each sent once, with buttons where useful
  ("Done" on a task, "Open").
- **Commands:**
  - `/today`: the My Day list.
  - `/task <text>`: personal task due today; `/task Fix CAPI for Acme tomorrow` understands
    today/tomorrow/a weekday/`25 Dec`, and links the client if a name matches.
  - `/lead <name> [email or phone]`: new lead (duplicate check first; replies with what it found).
  - `/paid <client> <amount>`: e.g. `/paid acme $500` or `/paid Hannah 400 GBP`. Finds the client
    (fuzzy), matches an open invoice with that amount if there is one, uses the client's platform fee
    and your default withdrawal profile, and **shows the breakdown with Confirm / Cancel buttons**
    before saving ("$500 → fee $50 → net ৳53,120 at 122.45"). Fires `payment.received`.
  - `/help`.
- **How messages arrive:** in production a Telegram webhook with Telegram's secret-token header; on
  your PC the ticker polls instead (only one of the two can be on; `pnpm telegram:init` sets it).
- No new package: plain `fetch` to the Bot API.

### 4e CSV import

- **Settings → Data → Import:** pick clients, projects or payments; upload a CSV (UTF-8, Excel's BOM
  is fine, up to 5,000 rows).
- **Column mapping:** guessed from headers (PixDesk's own export maps itself), editable dropdowns.
- **Preview:** every row checked with the same rules as the forms: phone vs country warning,
  duplicates (against your clients and within the file), unknown client names for projects and
  payments, bad money or dates. Errors are listed per row; you import the good rows or fix the file.
- **Payments:** money as decimals with a currency column; fee and FX columns if present, otherwise
  the profiles and **that day's rate** are used (fetched and stored per payment, as always).
- **Import** runs in one transaction and records an import batch; **"Undo import"** (Settings → Data,
  30 days) moves exactly those rows to Trash. Activity log: "Import: 42 clients from upwork.csv".
- Own small CSV parser (RFC 4180, the reverse of the exporter), unit-tested; no new package.

### 4f PWA

- Web app manifest (name, colours for light/dark, standalone, shortcuts: My Day, New task, Log
  payment), icons made by Next's built-in image generation from one SVG (no new package), Apple
  touch icon and splash colour for iPhone.
- **Service worker:** caches only static files (JS, CSS, fonts, icons). Pages and data are never
  cached on the device, so a lost phone holds nothing; offline you get a plain "You're offline" page.
- **Install** button in Settings (and the browser's own prompt); short iPhone instructions.
- Mobile check of every page in the phone viewport; fix whatever looks cramped.

### 4g Deploy and acceptance

- **Railway** (you create the service, I guide; Q1): Dockerfile build, EU West region (close to
  your Supabase in Ireland), env vars from `.env.example`, health check, the ticker running.
- Telegram switched to webhook mode on the live URL; the production URL added to Supabase Auth.
- **n8n workflow** in `docs/n8n/payment-to-task.json` for you to import: Webhook trigger
  (`payment.received`) → Code node (checks the signature) → HTTP Request (`POST /api/v1/tasks`
  "Thank-you message to <client>", due tomorrow, linked to the payment's project).
- Live run of the acceptance test: log a payment in PixDesk, see the task appear.
- README (deploy, API, webhooks, Telegram, import), CLAUDE.md, handover note.

## 3. Database changes (one migration, `0005_phase4`)

| Table / column                                 | What                                                                                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `api_keys`                                     | name, prefix, hash (unique), scopes, expires_at, last_used_at, revoked_at                                                             |
| `webhook_endpoints`                            | name, url, events, secret (ciphertext), active, failing_since, paused_at                                                              |
| `webhook_deliveries`                           | endpoint, event id, type, payload, dedupe key (unique per endpoint), status, attempts, next_attempt_at, last code/error, delivered_at |
| `inbound_links`                                | purpose (lead or calendar), name, token hash, default lead source, last_used_at, revoked_at                                           |
| `import_batches`                               | kind, file name, row counts, undone_at                                                                                                |
| `import_batch_id` on clients/projects/payments | which import made the row (for Undo)                                                                                                  |
| `telegram_alerts`                              | dedupe key per alert sent (like notifications), message id (to edit "Done" buttons)                                                   |
| `settings` (new columns)                       | telegram chat id, link code hash + expiry, last update id, digest time + days, digest_sent_on, alert kinds, ticked_at                 |

All with `owner_id`, RLS policies and owner filters, like every table. Non-destructive: only new
tables and new nullable/defaulted columns. New owner-scoped tables go into `BACKUP_TABLES`
(deliveries and Telegram alerts are left out of backups, like notifications).

**Middleware:** `/api/v1/*`, `/api/hooks/*`, `/api/telegram/*`, `/api/cron` and the `.ics` feed skip the
session check and do their own (key, token or secret); every other route is unchanged. A unit test
lists every `/api` route and fails if one has no auth check.

## 4. New env vars and dependencies

- `CRON_SECRET` (made by the setup script), `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`
  (made by `pnpm telegram:init`). Never printed.
- **No new packages.** Telegram, webhooks and the CSV parser use `fetch` and Node's crypto; icons use
  Next's built-in image generation.
- **No paid services**, except that a Railway service adds usage to your existing Railway bill
  (small for one user; check your plan's usage page). Telegram and Google Calendar feeds are free.

## 5. Tests

- **Vitest, logic:** key format, hashing and scope checks; webhook signing and the verify recipe
  (also against a fixed test vector in the README); retry schedule; event payload shapes; lead
  payload parsing (JSON, form post, Calendly) and duplicate routing; Telegram command parsing
  (`/paid acme $500`, `/task … tomorrow`, dates around Dhaka midnight); digest content and the "once a
  day at 9:00 Dhaka" rule; ICS output; CSV parser (quotes, newlines, BOM, Excel's `;`), column
  guessing, row validation; manifest.
- **DB-level checks (scratch script, rolled back):** the event row rolls back with its change; a
  dedupe key sends once; two tickers claim the digest only once.
- **Playwright:** make an API key, call the API from the test (create a client, read it back, fail
  with a revoked key); add a webhook pointing at a tiny local receiver in the test and see a signed
  `payment.received`; post to a lead link and find the lead; import a 5-row CSV with one bad row and
  undo it. Cleans up after itself, as before. Telegram is checked by hand (it needs your phone).

## 6. Questions for you

1. **Deploy to Railway in this phase?** n8n (on Railway) and Telegram webhooks need a public https
   URL. _(Recommended: yes, in slice 4g, EU West region, using your current Supabase project as
   production since your real data is already there. Railway usage for one small app is a few dollars
   a month on your existing plan; you create the service, I'll walk you through it.)_
2. **Scheduler:** a ticker inside the app every minute, plus `/api/cron` as a backup?
   _(Recommended: yes. Nothing extra to run or pay for. Optionally point an n8n Schedule node at
   `/api/cron` every 5 minutes as a safety net.)_
3. **Digest days:** every day at 9:00, or only your work days (Sun–Thu)?
   _(Recommended: work days at 9:00, plus Friday/Saturday only if something is overdue. Editable.)_
4. **Instant Telegram alerts:** which ones? _(Recommended: high/urgent task due today, deadline
   today/overdue, invoice overdue, new lead from the inbox, forgotten timer, failing webhook. Quiet
   from 22:00 to 8:00; anything in that window waits for the digest.)_
5. **`/paid` fees:** use the client's platform fee profile (from their lead source) and your default
   withdrawal profile, always shown for confirmation? _(Recommended: yes; "Edit in app" button if
   it's not right.)_
6. **Google Calendar:** a subscribable `.ics` feed instead of a real Google sync (which needs a
   Google Cloud project and OAuth)? _(Recommended: the feed. One-way, as the spec says, and nothing to
   set up at Google.)_
7. **API reach:** keys can't touch the vault, settings, backups, keys or webhooks. Payments and
   invoices can be created and voided through the API but never hard-deleted. _(Recommended: as
   written.)_

## 7. What you'll need to do

- Answer the questions above.
- 4d: create a bot with @BotFather in Telegram (2 minutes, free), run `pnpm telegram:init` and paste
  the token into its window, then send the `/start` code to your bot.
- 4g: create the Railway service and paste env vars (I'll give you the exact list and steps), import
  the n8n workflow and paste its API key and signing secret into n8n's credentials.
- Click through each slice when I say it's ready.
