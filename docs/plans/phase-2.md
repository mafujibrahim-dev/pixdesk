# Phase 2 plan: Money

Status: **draft for review**. No code until "go".

Scope from the spec: payments with fee/FX breakdown, fee profiles, invoices + PDF, retainers,
expenses, profit per client, analytics.

Acceptance (spec): unit tests prove that

1. **FX snapshots never change old totals**: changing today's rate (or any later rate) leaves every
   saved payment, invoice and expense total exactly as it was.
2. **Net BDT = (gross − platform fee − withdrawal fee) converted at the stored rate.**

Moves to Phase 3 because it needs time tracking: effective hourly rate, billable hours, capacity,
invoicing from time entries, "bill extra revision". The invoice code leaves room for these.

---

## 1. Build order (6 slices, each ends clickable, tested and committed)

| #   | Slice                                                                                                      | You can click through                            |
| --- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| 2a  | **Money core**: FX rates (fetch + cache + override), fee maths, fee profiles in Settings, acceptance tests | Settings → Fees; edit Upwork/Payoneer numbers    |
| 2b  | **Payments**: log a payment, live gross → fees → FX → net BDT breakdown, payments list with totals         | Log a payment and see the net BDT                |
| 2c  | **Invoices + PDF**: create from a project or blank, line items, VAT, numbering, payment profiles, PDF      | Make an invoice, download the PDF, mark it paid  |
| 2d  | **Retainers + expenses**: monthly drafts, expenses per client or general, recurring expenses               | Add a retainer, see its draft invoice appear     |
| 2e  | **Money everywhere**: client page (lifetime value, paid, due, profit), dashboard cards, search, quick add  | Dashboard shows receivables and this month's net |
| 2f  | **Analytics** + e2e test                                                                                   | Charts for any date range                        |

## 2. How the money maths works

All amounts are `bigint` minor units + currency (already the rule). Rates are **not** money: stored as
`numeric(20,10)` (exact decimal), handled in code as scaled `bigint`, never `Number`.

**A payment** (e.g. a $1,000 Upwork milestone withdrawn through Payoneer):

```
gross                 $1,000.00   what the client paid
− platform fee          $100.00   from the "Upwork" fee profile (10%), editable per payment
− withdrawal fee         $20.00   from the "Payoneer" profile (2%), editable per payment
= net                   $880.00
× rate to BDT          121.4500   snapshot for the received date, or your real Payoneer rate
= net BDT            ৳106,876.00   stored, never recalculated
```

- Fees are calculated **in the payment's currency**, rounded half-up to the minor unit, then shown
  for you to adjust before saving (platforms round differently; your number wins).
- Each payment also stores a **rate to your reporting currency** (USD by default), so reports can show
  "$ and ৳" without converting old money at today's rate.
- Stored on the row: gross, platform fee, withdrawal fee, rate to BDT, net BDT, rate to reporting,
  net in reporting currency, and whether each rate was **fetched or typed in by you**.
- Changing a fee profile or tomorrow's rate changes **future** suggestions only. Editing an old
  payment keeps its stored rate unless you change it on purpose.

**FX rates**

- Source: the free **fawazahmed0 currency API** (no key, includes BDT, has past dates, so a payment
  you log late still gets that day's rate). Fallback: open.er-api.com (latest only). Both free.
- Rates are fetched **when needed** and cached in an `fx_rates` table per day, so no scheduler is needed
  until Phase 4. If both sources fail, the form asks you to type the rate in.
- Any rate can be overridden per payment / invoice / expense (e.g. the rate Payoneer actually gave you).

## 3. Database changes (one migration, `0003_phase2`)

All **additive**: nothing is dropped or rewritten.

| Table / change                                                                       | Notes                                                                                     |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `fee_profiles` name, kind (platform / withdrawal), percent, fixed fee + currency     | Seeded: Upwork, Fiverr, Direct, Payoneer, Wise, Bank (see Q1). Editable, never hard-coded |
| `fx_rates` date, base, quote, rate, source                                           | Daily cache; unique per (date, base, quote)                                               |
| `payment_profiles` name, method, instructions text                                   | "Payoneer (USD)", "Wise (GBP)", "Bank BDT": printed on invoices                           |
| `invoices` number, client, currency, status, issue/due date, tax %, totals, FX       | Status: draft, sent, partially paid, paid, void. **Overdue is calculated** (see below)    |
| `invoice_items` invoice, project (optional), description, qty, unit price, amount    | Qty in thousandths so 1.5 hours works later                                               |
| `invoice_counters` owner, year, last number                                          | PIX-2027-001, restarts yearly; locked row, so no duplicate numbers                        |
| `payments` client, project?, invoice?, amounts, fees, both rates, net, method, note  | Fee profile ids kept for reports by platform                                              |
| `expenses` client?, project?, category, amount, FX snapshot, date, recurring         | Categories: tools, hosting, ads, subscriptions, other                                     |
| `retainers` client, project?, amount, currency, day of month, next date, active      | Generates draft invoices                                                                  |
| `clients.won_at`, `clients.lost_at`                                                  | For "average time to close"; back-filled from the activity log                            |
| `settings`: address, logo URL, default payment profile, default fee profiles, VAT ID | Invoice branding                                                                          |

RLS policies, owner indexes and `deleted_at` on every new table, as in Phase 1. Payments, invoices
and expenses go through Trash like everything else.

**Overdue** is not a stored status: an invoice is overdue when it's sent or partially paid and its due
date is before today in Dhaka. That way it can never be stale and needs no nightly job. A reminder
appears in the bell (same sync as tasks).

**Project payment status** (unpaid / partially paid / paid) becomes automatic from linked payments,
with a manual "not applicable".

## 4. Features in detail

**Payments** (`/payments`)

- Log payment: client, project (optional), invoice (optional; pre-fills amount and currency),
  received date, gross + currency, platform and withdrawal profile (defaults from the project's
  source platform), fees, rate, method, note. The breakdown updates live as you type.
- List: filters by client, platform, month; totals per currency plus net BDT total.
- Recording a payment against an invoice moves it to partially paid / paid automatically.

**Invoices** (`/invoices`)

- New invoice from a project (one line per project, value pre-filled), from a retainer, or blank.
  Multiple projects on one invoice allowed.
- Line items, optional VAT/tax % with its label and a note (e.g. "Reverse charge"), payment profile,
  due date (default issue + 14 days, set in Settings).
- Statuses: Draft → Sent (you mark it; sending email is out of scope, see Q5) → Partially paid → Paid;
  Void keeps the number. A sent invoice's lines are locked; edit by voiding and copying.
- **PDF** with your business name, logo, address, client details, lines, totals, payment instructions.
  Download from the invoice page. ৳ and other symbols use an embedded font (Noto Sans, free license).
- List with outstanding total per currency and an overdue filter.

**Retainers**

- Client, amount, currency, day of month, linked project. On the date, a **draft** invoice is created
  and a bell reminder tells you to review and send it.
- Runs when you open the app (same throttled sync as reminders), catching up on any missed months.
  Phase 4's scheduler will call the same code.

**Expenses** (`/expenses`)

- Amount + currency with an FX snapshot, date, category, client/project (optional), note.
- Recurring monthly expenses (e.g. Stape, hosting) create next month's entry the same way retainers do.

**Money on existing screens**

- **Client page**: lifetime value (all payments, net BDT and reporting currency), paid, due (open invoices),
  client expenses, **profit = net income − client expenses**. These were hidden in Phase 1.
- **Dashboard**: outstanding receivables (per currency + ৳ estimate at today's rate, labelled
  _estimate_), received this month (gross and net ৳), overdue invoices in the Today panel.
- **Search** gains invoices (by number or client); quick actions "Log payment", "New invoice", "New expense".
  Header Quick add gets Payment. Shortcut `$` logs a payment.

**Analytics** (`/analytics`, any date range, $ and ৳ toggle)

- Revenue over time, gross vs net BDT (monthly bars)
- Revenue by source platform, by client, by service type
- Lead conversion and win rate by lead source; average days to close
- Client lifetime value; retention and churn (a client counts as retained if they paid in both the
  previous and the current period)
- Fees paid by platform (how much Upwork / Payoneer actually cost you)
- Effective hourly rate and capacity: shown as "Phase 3" placeholders

## 5. New dependencies (free)

`@react-pdf/renderer` (MIT) for PDFs, `recharts` (MIT) for charts, Noto Sans font files (OFL).
No paid services, no API keys.

## 6. Tests

- **Vitest, acceptance**: net BDT formula across currencies, fee rounding, percent + fixed fees;
  snapshot test: save payments, invoices and expenses, change the cached rates, totals unchanged;
  manual override beats the fetched rate.
- **Vitest, logic**: invoice totals with tax and quantities, invoice numbering across years, overdue in
  Dhaka time around midnight, invoice / project status from payments, retainer catch-up dates,
  profit per client, retention/churn, date-range bucketing.
- **Vitest, FX**: rate parsing to scaled bigint, source fallback, cache hit (no network in tests).
- **Playwright**: log a payment and check the breakdown; create an invoice from a project, download
  the PDF, record a payment, invoice becomes Paid and the client page shows it. Cleans up after itself.

## 7. Questions for you

1. **Your real fees.** I'll seed these, editable later. Correct any that are wrong for you:
   Upwork 10%, Fiverr 20%, Direct 0%, Payoneer withdrawal 2%, Wise withdrawal 0.5%, Bank transfer 0%.
   _(Recommended: give me your actual numbers, or accept these and edit them in Settings.)_
2. **FX source:** the free fawazahmed0 API with manual override, as above? _(Recommended: yes.)_
3. **Payment currency must match the invoice currency?** If a client pays a USD invoice in GBP, you'd log
   it without linking, or I add conversion between them. _(Recommended: must match; simpler and
   the rare case still works without a link.)_
4. **Invoice details:** what should the PDF show? Business name "PixGads", your address, logo, VAT/tax
   ID if any. You can fill these in Settings later. _(Recommended: I build the Settings page; you fill it
   in when convenient. The PDF hides empty fields.)_
5. **Sending invoices by email** is not in the spec and needs an email service. _(Recommended: not in
   Phase 2. Download the PDF, send it yourself, click "Mark sent".)_
6. **Retainers and recurring expenses** create their entries when you open the app (no scheduler until
   Phase 4)? _(Recommended: yes.)_
7. **Demo money data:** add realistic payments, invoices (paid, part-paid, overdue), retainers and
   expenses to `db:seed`, marked `is_demo` like the rest? _(Recommended: yes.)_

## 8. What you'll need to do

Answer the questions above (especially Q1, your real fees) and click through each slice when I say
it's ready. No new keys or accounts are needed.
