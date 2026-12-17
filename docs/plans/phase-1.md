# Phase 1 plan: Core

Status: **draft for review**. No code until "go".

Scope from the spec: clients + pipeline, client page, notes, projects + tasks + checklists, progress
bars, project updates, link attachments, My Day, dashboard, Cmd/Ctrl+K search, in-app notifications,
activity log, soft delete + Trash.

Acceptance (spec):

1. Search finds any client, project or task by partial name.
2. A due-today task appears in notifications.
3. Wrong phone/country shows a warning.
4. A duplicate client is detected.

Money (fees, FX, invoices, profit, lifetime value) stays in Phase 2. Where a Phase 1 screen has a money
slot (client page "paid / due / profit"), it is **hidden** until Phase 2, not shown as zeros.

---

## 1. Build order (6 slices, each ends clickable, tested and committed)

| #   | Slice                                                                                                                                             | You can click through                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 1a  | **Foundations**: UI kit, data-access layer, activity log, soft delete, toasts                                                                     | Toast + confirm dialog on a test delete      |
| 1b  | **Clients**: list + kanban pipeline, add/edit form with phone/country check and duplicate detection, Mark Lost with reason                        | Add/edit/move clients; see warnings          |
| 1c  | **Client page**: contact actions, local-time chip, notes timeline, attachments, projects list, follow-up date                                     | Open a client, add notes and links           |
| 1d  | **Projects & tasks**: project list + kanban by status, project page with tasks, checklists, progress bar, update log, attachments; personal tasks | Full project workflow                        |
| 1e  | **My Day + Dashboard**                                                                                                                            | Morning view and dashboard with real numbers |
| 1f  | **Search, notifications, Trash** + e2e acceptance tests                                                                                           | All four acceptance checks                   |

## 2. Database changes (one migration, `0002_phase1`)

All **additive**: nothing is dropped or rewritten.

| Change                                                                                                                                | Why                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `CREATE EXTENSION pg_trgm` (in `extensions` schema)                                                                                   | Fast partial-name search                               |
| Trigram GIN indexes on `clients(name)`, `clients(company)`, `clients(email)`, `projects(title)`, `tasks(title)`, `client_notes(body)` | "acm" finds "Acme Ltd" in ms                           |
| `clients.sort_order int`                                                                                                              | Card order inside a pipeline column                    |
| `projects.sort_order int`                                                                                                             | Card order inside a status column                      |
| `tasks.my_day_on date`                                                                                                                | Pin any task to My Day for a given Dhaka date (see Q2) |
| `settings.notifications_synced_at timestamptz`                                                                                        | Throttle the notification check (§6)                   |
| Partial indexes `WHERE deleted_at IS NULL` on the main list queries                                                                   | Lists stay fast as Trash fills                         |

No table for "Trash": it's every row with `deleted_at` set.

## 3. Code structure

```
src/server/                  server-only data layer (every query scoped by ownerId)
  db-scope.ts                owned(table) + notDeleted helpers
  activity.ts                logActivity() + "Client A: Opportunity → Won" formatter
  soft-delete.ts             softDelete / restore / purge, cascades by shared deleted_at
  clients/   queries.ts actions.ts duplicates.ts
  projects/  queries.ts actions.ts
  tasks/     queries.ts actions.ts
  notes/ attachments/ updates/ checklists/
  search.ts  notifications.ts  dashboard.ts
src/lib/validation/          Zod schemas shared by forms and actions
src/lib/phone.ts             parse/format + country check (libphonenumber-js)
src/lib/countries.ts         country list, names (Intl.DisplayNames), default timezone
src/components/ui/           + dialog, dropdown, select, popover, command, badge, tabs,
                             textarea, checkbox, progress, tooltip, skeleton, date picker, sonner
src/components/{clients,projects,tasks,search,notifications}/
src/app/(app)/clients/[id]/ projects/[id]/ trash/
```

Rules carried from CLAUDE.md: every mutation is a Server Action with a Zod schema, runs in one
transaction with its activity-log row, and filters by `ownerId`. Reads always exclude `deleted_at`.

## 4. Features in detail

**Clients & pipeline**

- List view (sortable table, bulk select → change stage / delete) and Kanban by stage
  (New lead → Opportunity → Proposal sent → Won → Lost; Lost hidden unless "Show lost").
- Drag between columns with `@dnd-kit`; optimistic move, rolls back with a toast on error.
- Moving to **Lost** opens a dialog that requires a reason (DB already enforces it).
- Filters: lead source, tag, country. Card shows company, expected value (labelled _expected_),
  follow-up date (red if overdue), local-time chip.
- Form: name, company, website, email, phone (country picker + number), country, timezone
  (defaults from country, editable), lead source, stage, expected value + currency, follow-up, tags.

**Phone / country check** (acceptance 3)

- Phone stored as E.164. If the number's country ≠ client country → yellow warning
  "This is a UK number but the client is in the US" with "Save anyway". Never blocks saving.

**Duplicate detection** (acceptance 4)

- Before save, check other non-deleted clients for: same email (case-insensitive), same phone
  (E.164), or same company after normalising (case, spaces, punctuation, and suffixes like
  Ltd / LLC / Inc / GmbH / B.V.). Matches show "Possible duplicate: Harbour & Co Candles (same email)"
  with **Open existing** or **Save anyway**. Also checked on edit (excluding itself).

**Client page**

- Header: name, company, stage, one-click **WhatsApp** (`wa.me/<E.164>`), **email** (`mailto:`),
  **call** (`tel:`), local time "14:05 in London", follow-up date picker.
- Tabs: Overview (projects + progress), Notes timeline (newest first, add inline), Links
  (attachments), Activity (this client's log). Access vault comes in Phase 3.

**Projects & tasks**

- Project list + Kanban by configurable status; columns wrap/scroll inside the board, never the page
  (no horizontal overflow on a laptop).
- Project page: details, **progress bar** = (done tasks + done checklist items) ÷ (all tasks + all items),
  task list with drag reorder, per-task checklist, project checklist, update log
  (update / client feedback / revision request), links.
- Personal tasks (no project) live on My Day and a "Personal" filter.
- Task fields: title, priority, due date+time (Dhaka), status, checklist. Recurring tasks: the
  fields exist; generating the next occurrence on completion is included (simple RRULE: daily,
  weekly by day, monthly by date).

**My Day**

- Sections: Overdue, Due today (Dhaka day), Pinned for today, Follow-ups due today/overdue,
  Deadlines in the next 7 days. Quick-add task box; check off inline.

**Dashboard (Phase 1 subset)**

- KPI cards: active projects, new leads this month, tasks due today, follow-ups due.
  (Money and billable-hours cards arrive with Phases 2–3.)
- Today panel, pipeline by stage with **expected** value per currency (never mixed with
  confirmed values), deadlines next 7 days, recent activity.

**Search** (acceptance 1)

- Ctrl/Cmd+K palette (`cmdk`), live results after 2 characters (debounced 150 ms) grouped into
  Clients, Projects, Tasks, Notes; partial match anywhere in the name. Quick actions:
  New client / project / task, Go to section. Arrow keys + Enter; prefetch on highlight.

**Notifications** (acceptance 2)

- Bell with unread count; list with mark read / mark all read; click goes to the item.
- Generated by `syncNotifications(owner)`, which creates (once each, via `dedupe_key`):
  task due today (**all priorities; high/urgent marked important**), task overdue, follow-up due.
- When it runs: right after a task/client is saved, and on page load at most every 5 minutes.
  A cron route (`/api/cron/notifications`, secret-protected) is added now so Phase 4's scheduler and
  Telegram can call it.

**Activity log**

- Every create / update / delete / restore / stage or status change writes a row:
  "Brightpath Solar: Proposal sent → Won", "Task 'QA purchase event' completed".
  Shown on the dashboard, client page and project page.

**Soft delete + Trash**

- Every delete asks for confirmation, then shows an **Undo** toast (8 s).
- Deleting a client also moves its projects, tasks, notes and links to Trash; restoring brings
  them all back (they share the same `deleted_at`).
- Trash page (Settings → Trash and Ctrl+K): restore or delete forever, grouped by type.
- Items older than 30 days are removed for good (see Q3).

**Shortcuts & UX**

- `Ctrl+K` search, `C` new client, `P` new project, `T` new task, `G` then `D/M/C/P` to jump,
  `?` shows all shortcuts. Quick-add menu in the header becomes live.
- Skeleton loaders on every page, optimistic updates, links prefetch on hover.

## 5. New dependencies (all free, MIT)

`cmdk`, `@dnd-kit/core`, `@dnd-kit/sortable`, `sonner`, `libphonenumber-js`, `react-day-picker`,
`countries-and-timezones`, plus Radix primitives used by shadcn components
(dialog, dropdown-menu, select, popover, checkbox, tabs, tooltip, progress).

## 6. Tests

- **Vitest (logic):** duplicate matching + company normalising; phone/country check; progress
  calculation; activity summary text; "due today / overdue" in Dhaka time around midnight;
  notification dedupe keys; recurrence next-date; search query building.
- **Vitest (database, against the dev project in a rolled-back transaction):** owner scoping,
  soft delete cascade + restore, notification sync creating exactly one row.
- **Playwright:** the four acceptance checks end to end, plus create client → project → task →
  complete → progress bar moves. See Q4 for how tests sign in.

## 7. Questions for you

1. **Is this Supabase project your real one** (it's labelled _Production_ in Supabase), where your real
   clients will live? If yes, I'll mark all demo rows and add `pnpm.cmd db:unseed` to remove them
   in one go before you start using it for real. _(Recommended either way.)_
2. **My Day:** besides due/overdue tasks and follow-ups, do you want to **pin any task to today**
   (e.g. work you plan to do though it's due Friday)? _(Recommended: yes; it's the `my_day_on` column.)_
3. **Trash:** after 30 days, delete for good automatically? _(Recommended: yes; the spec's "30-day
   Trash". Until the Phase 4 scheduler exists, the clean-up runs when you open the Trash.)_
4. **E2E tests need to sign in with 2FA.** Recommended: a small one-time window (like the account
   one) where you type your password into `.env.test.local`; the tests then add their own extra
   authenticator ("e2e") to your account, so your phone's code isn't needed. Alternative: skip
   signed-in browser tests and rely on unit/database tests plus your own click-through.
5. **Notifications for every due-today task, or only high/urgent?** The spec requires high-priority;
   I recommend all, with high/urgent highlighted.

## 8. What you'll need to do

Only answer the questions above and click through each slice when I say it's ready. No new keys
or accounts are needed for Phase 1.
