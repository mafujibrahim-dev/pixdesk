# BUILD SPEC — PixDesk (personal freelance business OS)

> Paste this whole file into Claude Code (or save it in an empty project folder as `BUILD_SPEC.md` and tell Claude Code: "Read BUILD_SPEC.md and start with Phase 0").

---

## 1. Who you are building for

You are building a **private, single-user web app** for me, Mafuj Ibrahim, a freelance performance marketer and tracking specialist based in Bangladesh (brand: pixgads.com). I serve eCommerce and lead-gen clients in the UK, USA and EU, get work through Upwork, Fiverr, LinkedIn, referrals and cold outreach, and get paid in USD, GBP and EUR. Then I withdraw to BDT through Payoneer or Wise.

The app replaces spreadsheets and scattered notes. It answers four questions every morning:
1. What must I deliver today, and for whom?
2. Who owes me money, and how much lands in my bank in BDT after fees?
3. Which leads need a follow-up?
4. Which clients and lead sources are actually profitable?

**Only one user (me).** No sign-up, no teams, no pricing plans, no paywall, no trial limits. Never lock a feature.

---

## 2. How you must work

1. **Plan first.** Before writing code for any phase, show me the plan: files, DB tables and migrations, and anything you are unsure about. Wait for my "go".
2. **Build phase by phase** (Section 8). Each phase ends with a working app I can click through, seed data, passing tests and a short "what changed + how to test" note.
3. **Ask before** destructive migrations, adding a paid service, or changing the stack.
4. **Commit after each working step** with clear messages.
5. Keep a `CLAUDE.md` in the repo with the stack, commands, conventions and decisions made, and update it as you go.
6. Write a `README.md` covering local setup, env vars and deployment.

---

## 3. Tech stack (default; tell me if you see a strong reason to change)

- **Framework:** Next.js (App Router) + TypeScript (strict)
- **DB:** PostgreSQL through Supabase (I already use Supabase). Use Drizzle ORM or Prisma with migrations in the repo.
- **Auth:** Supabase Auth with a single email allowlist (my email only) + TOTP 2FA. Every other email is rejected.
- **UI:** Tailwind CSS + shadcn/ui, lucide icons, light + dark mode
- **Validation:** Zod on every form and API input
- **PDF:** `@react-pdf/renderer` (or similar) for invoices
- **Jobs/cron:** Supabase cron or a simple scheduled route (daily digest, reminders, recurring invoices, FX fetch)
- **Hosting:** Railway (I already host n8n there) or Vercel. Provide a Dockerfile.
- **Tests:** Vitest for logic (money, FX, fees, dates), Playwright for the main flows

**Alternative I may choose instead:** Laravel 11 + Livewire + MySQL on my cPanel hosting (I already run a Laravel store there). Only switch if I say so.

---

## 4. Global rules (non-negotiable; these come from bugs I found in a similar app)

- **Timezone:** Asia/Dhaka for "today", due dates and reminders. Store UTC in the DB and convert in the UI. "Today's tasks" must reset at Dhaka midnight, not UTC midnight.
- **Work week:** Sunday to Thursday by default (configurable).
- **Money:** store amounts as integer minor units (cents/paisa) + ISO currency code. Never floats.
- **FX:** every payment, invoice and expense stores the **exchange rate on its own date** (a rate snapshot). Old revenue must never change when today's rate changes. Fetch daily rates from a free API that supports BDT, and allow a manual rate override per transaction (e.g. the real Payoneer rate I got).
- **Base currencies:** reports show both a "reporting currency" (default USD) and BDT.
- **Global search actually works:** Cmd/Ctrl+K command palette with live results across clients, projects, tasks, invoices and notes, plus quick actions ("new task", "log payment").
- **Validation:** phone input with a country picker. The country code must match the client's country, or show a warning. Detect duplicate clients by email, phone or company before saving.
- **No hard deletes:** soft delete with a 30-day Trash and Undo toasts. Every delete needs confirmation.
- **Activity log:** clear before → after format ("Client A: Opportunity → New lead").
- **Notifications work:** in-app bell + Telegram (Phase 4). A due-today high-priority task must create a notification.
- **Empty states always have a CTA** ("+ Create your first project").
- **Fast:** skeleton loaders, optimistic updates, prefetch on hover. No page should feel blocked.
- **Responsive:** must work well on mobile (PWA installable).
- **Data export:** one-click ZIP of CSVs for everything, plus a JSON backup and restore.

---

## 5. Data model (starting point; refine and show me before migrating)

- **clients**: name, company, website, email, phone, country, timezone, lead_source (enum, configurable: Upwork, Fiverr, LinkedIn, Referral, Cold outreach, Facebook, Website, Other), stage (New lead, Opportunity, Proposal sent, Won, Lost), lost_reason, expected_value + currency, next_follow_up_at, tags, notes count, created_at
- **client_notes**: client_id, body, created_at (timeline)
- **access_vault**: client_id, platform (GTM, GA4, Google Ads, Meta BM, Shopify, Stape, Hosting, Other), account/container ID, access level, granted_on, revoked_on, notes. **Encrypt secrets at rest.** Never store raw passwords unless encrypted, and hide them behind a reveal-with-2FA action.
- **projects**: client_id, title, service_type, pricing_type (fixed, hourly, retainer), value + currency, hourly_rate, status (Not started, In progress, Waiting on client, On hold, Completed, Cancelled; statuses configurable), payment_status, start_date, deadline, payment_due_date, revisions_included, description, source_platform (for fee calculation)
- **tasks**: project_id (nullable for personal tasks), title, priority, due_at, status, order, is_recurring + rule, completed_at
- **checklist_items**: project_id or task_id, text, done
- **project_updates**: project_id, body, type (update, client feedback, revision request), created_at
- **revisions**: project_id, requested_at, description, counts_against_included (bool)
- **attachments**: project_id or client_id, label, url (links only, no file storage needed)
- **time_entries**: project_id, task_id, started_at, ended_at, duration, note, billable
- **retainers**: client_id, amount + currency, interval (monthly), next_invoice_date, active
- **invoices**: number (auto, e.g. PIX-2026-001), client_id, project_id(s), line items, currency, subtotal, tax/VAT, total, status (Draft, Sent, Paid, Partially paid, Overdue, Void), issue_date, due_date, payment instructions (Payoneer/Wise/bank, selectable profiles)
- **payments**: client_id, project_id, invoice_id, gross_amount + currency, platform_fee, withdrawal_fee, fx_rate_to_bdt, net_bdt, received_on, method, note
- **expenses**: client_id (nullable), category (tools, hosting, ads, subscriptions, other), amount + currency, fx snapshot, date, recurring
- **fee_profiles**: name (Upwork, Fiverr, Direct, Payoneer, Wise), percent, fixed fee, applies_to (platform or withdrawal). Editable, because platforms change fees.
- **project_templates**: name, service_type, default tasks, checklist, price, revisions_included
- **notifications**, **activity_log**, **settings**, **api_keys**, **webhooks**

---

## 6. Features

### A. Dashboard
- KPI cards: active projects, outstanding receivables (with BDT equivalent), received this month (gross / net BDT), new leads this month, billable hours this week
- Today: tasks due today and overdue, follow-ups due, deadlines in the next 7 days, overdue payments
- Pipeline summary by stage with **expected** value (clearly labeled as expected, never mixed with confirmed project value)
- Recent activity
- Every client shows a "their local time now" chip

### B. Clients and pipeline
- Kanban + list views, drag between stages, filters by source/tag/country, "show lost"
- Client page: contact info, one-click WhatsApp / email / call, local time, lifetime value, paid, due, profit, projects, notes timeline, access vault, follow-up date
- Mark Lost requires a reason; win-rate and lost-reason analytics

### C. Projects and tasks (the must-haves)
1. Tasks **inside** projects, plus personal tasks not tied to a project
2. Progress bar on each card (done / total tasks + checklist)
3. Project update log (updates, client feedback, revision requests)
4. Link attachments (brief, contract, Drive links)
5. Calendar view: deadlines, follow-ups, payment due dates, tasks
6. Deadline reminders: 1 day before, on the day, and when overdue
7. Project templates: one-click new project with tasks, checklist and price (e.g. "GTM + GA4 setup", "Meta CAPI server-side", "Google Ads audit")
8. **Revision tracking:** "3 included, 2 used". A warning on the last one, and a one-click "bill extra revision" action that adds a line to the next invoice
9. **Time tracking:** start/stop timer in the header, manual entries, billable flag. Show the **effective hourly rate** on fixed-price projects (value ÷ hours)
- Kanban (configurable statuses, no horizontal overflow on a laptop) + list view + "My Day" view

### D. Money
- Payment log with gross → platform fee → withdrawal fee → FX → **net BDT** breakdown
- Invoices: create from projects, time entries or retainers; PDF with my branding; payment instruction profiles; partial payments; auto overdue status
- Retainers: auto-create draft invoices on schedule and notify me
- Expenses per client and general; **profit per client** = net income − client expenses
- VAT/tax field for EU clients (optional per invoice)

### E. Analytics
- Any date range
- Revenue over time (gross vs net BDT)
- Revenue by source platform, by client, by service type
- Lead conversion rate and win rate by source; average time to close
- Client lifetime value, retention and churn
- Effective hourly rate by client and service
- Capacity: hours booked vs available this month

### F. Integrations and automation (Phase 4)
- **REST API** with personal API keys (scoped, revocable) for clients, projects, tasks, payments, invoices
- **Outgoing webhooks** (HMAC-signed): client.created, client.stage_changed, project.status_changed, task.completed, invoice.sent, invoice.paid, payment.received, task.overdue. I will connect these to my self-hosted n8n.
- **Incoming webhook** to create a lead (for Calendly bookings, website forms, n8n)
- **Telegram bot:** daily 9:00 AM Dhaka digest (today's tasks, overdue items, follow-ups, money due), instant alerts, and commands: `/task <text>`, `/lead <name>`, `/paid <client> <amount>`, `/today`
- Google Calendar one-way sync for deadlines and follow-ups (optional)
- CSV import for clients, projects and payments

### G. AI (Phase 5, via the Anthropic API; key in env)
- **Voice note → task/note:** I upload or record a voice note in Bangla, Banglish or English. Transcribe it, extract tasks/notes/follow-up dates, and show a confirm screen before saving.
- Paste call notes → summary + next steps + suggested follow-up date
- Draft a follow-up message or proposal from client context
- Weekly insight email/Telegram: overdue money, best lead source, at-risk deadlines
- **Case study draft** from a completed project in **before → after** format (problem, setup, results, quote)
- Testimonial request message when a project is completed

---

## 7. UX and design
- Clean, calm, dense-but-readable layout. Sidebar: Dashboard, My Day, Clients, Projects, Calendar, Invoices, Payments, Expenses, Analytics, Settings.
- Header: Cmd+K search, quick add (client / project / task / payment / time), running timer, notifications, theme toggle
- Keyboard shortcuts for everything common; bulk actions in list views
- Currency always shown with its symbol; BDT shown as ৳
- UI language: English (keep text in one i18n file so I can add Bangla later)

---

## 8. Phases and acceptance criteria

**Phase 0: Setup.** Repo, stack, auth with my email allowlist + 2FA, DB connection, base layout, CLAUDE.md, README, seed script with realistic fake data (8 clients across UK/US/EU/BD, mixed currencies and sources).
✅ I can log in, nobody else can, and I see the empty shell with working navigation.

**Phase 1: Core.** Clients + pipeline, client page, notes, projects + tasks + checklists, progress bars, project updates, link attachments, My Day, dashboard, Cmd+K search, in-app notifications, activity log, soft delete + trash.
✅ Search finds any client, project or task by partial name. A due-today task appears in notifications. Wrong phone/country shows a warning. A duplicate client is detected.

**Phase 2: Money.** Payments with fee/FX breakdown, fee profiles, invoices + PDF, retainers, expenses, profit per client, analytics.
✅ Unit tests prove FX snapshots never change old totals, and that net BDT = gross − platform fee − withdrawal fee, converted at the stored rate.

**Phase 3: Delivery.** Time tracking, effective hourly rate, revision tracking + bill extra revision, project templates, calendar view, deadline reminders, access vault (encrypted), data export/backup.

**Phase 4: Automation.** REST API + API keys, signed webhooks, incoming lead webhook, Telegram bot + daily digest, CSV import, PWA.
✅ An n8n workflow can receive `payment.received` and create a task through the API.

**Phase 5: AI.** Voice note → tasks, call-note summary, message drafts, weekly insight, case study and testimonial drafts.

---

## 9. Security checklist
- Email allowlist + TOTP 2FA, secure session cookies, rate-limited login
- Row-level security on every table (only my user ID)
- Secrets in env vars only; vault fields encrypted with a key from env
- API keys hashed in the DB; webhooks signed with HMAC
- Daily automated DB backup; documented restore steps
- No secrets in the repo, logs or client bundle

---

Start with **Phase 0**. First reply with: your plan, the final schema proposal for Phase 0–1, any questions, and what you need from me (env vars, Supabase project, Telegram bot token, etc.). Do not write code until I say go.
