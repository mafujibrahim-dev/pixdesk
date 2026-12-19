import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgPolicy,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { authenticatedRole, authUid, authUsers } from "drizzle-orm/supabase";

/* ------------------------------------------------------------------ */
/* Shared column helpers                                               */
/* ------------------------------------------------------------------ */

/**
 * Every table: uuid id, owner_id (the single Supabase user), timestamps (UTC),
 * and deleted_at for soft delete (Trash keeps rows for 30 days).
 */
const baseColumns = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: uuid("owner_id")
    .notNull()
    .default(sql`auth.uid()`)
    .references(() => authUsers.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

/** Row-level security: a signed-in user sees and changes only their own rows. */
const ownerPolicy = (table: string) =>
  pgPolicy(`${table}_owner_all`, {
    as: "permissive",
    for: "all",
    to: authenticatedRole,
    using: sql`owner_id = ${authUid}`,
    withCheck: sql`owner_id = ${authUid}`,
  });

/** Money columns: integer minor units + ISO currency. */
const minor = (name: string) => bigint(name, { mode: "bigint" });
const currency = (name: string) => char(name, { length: 3 });
/** Exchange rates: exact decimals (never floats), read as strings. */
const rate = (name: string) => numeric(name, { precision: 20, scale: 10 });

/* ------------------------------------------------------------------ */
/* Enums                                                               */
/* ------------------------------------------------------------------ */

export const clientStage = pgEnum("client_stage", [
  "new_lead",
  "opportunity",
  "proposal_sent",
  "won",
  "lost",
]);
export const pricingType = pgEnum("pricing_type", ["fixed", "hourly", "retainer"]);
export const paymentStatus = pgEnum("payment_status", [
  "unpaid",
  "partially_paid",
  "paid",
  "not_applicable",
]);
export const taskPriority = pgEnum("task_priority", ["low", "medium", "high", "urgent"]);
export const taskStatus = pgEnum("task_status", ["todo", "doing", "done"]);
export const feeKind = pgEnum("fee_kind", ["platform", "withdrawal"]);
export const invoiceStatus = pgEnum("invoice_status", [
  "draft",
  "sent",
  "partially_paid",
  "paid",
  "void",
]);
export const expenseCategory = pgEnum("expense_category", [
  "tools",
  "hosting",
  "ads",
  "subscriptions",
  "other",
]);
export const projectUpdateType = pgEnum("project_update_type", [
  "update",
  "client_feedback",
  "revision_request",
]);

/* ------------------------------------------------------------------ */
/* Settings and configurable lists                                     */
/* ------------------------------------------------------------------ */

export const settings = pgTable(
  "settings",
  {
    ...baseColumns(),
    timezone: text("timezone").notNull().default("Asia/Dhaka"),
    /** 0 = Sunday … 6 = Saturday. Default Sunday–Thursday. */
    workDays: smallint("work_days")
      .array()
      .notNull()
      .default(sql`'{0,1,2,3,4}'::smallint[]`),
    reportingCurrency: currency("reporting_currency").notNull().default("USD"),
    invoicePrefix: text("invoice_prefix").notNull().default("PIX"),
    businessName: text("business_name").notNull().default("PixGads"),
    businessEmail: text("business_email"),
    businessWebsite: text("business_website").default("https://pixgads.com"),
    /** Last time due/overdue notifications were generated; throttles the check. */
    notificationsSyncedAt: timestamp("notifications_synced_at", { withTimezone: true }),
    /** Invoice branding (Phase 2). Empty fields are left off the PDF. */
    businessAddress: text("business_address"),
    logoUrl: text("logo_url"),
    taxId: text("tax_id"),
    invoiceDueDays: smallint("invoice_due_days").notNull().default(14),
    invoiceFooter: text("invoice_footer"),
    defaultPaymentProfileId: uuid("default_payment_profile_id"),
    /** Phase 3: working minutes per work day, for capacity (360 = 6 h). */
    workMinutesPerDay: smallint("work_minutes_per_day").notNull().default(360),
    /** Dhaka day of the last automatic backup. */
    backupTakenOn: date("backup_taken_on"),
    /** The starter project templates were added once (deleting them doesn't bring them back). */
    templatesSeeded: boolean("templates_seeded").notNull().default(false),
    /** Phase 4: when the background scheduler last ran (Settings shows it). */
    tickedAt: timestamp("ticked_at", { withTimezone: true }),
    /** Phase 4: the one Telegram chat the bot answers (set by /start <code>). */
    telegramChatId: text("telegram_chat_id"),
    /** Hash of the one-time /start code, and when it stops working. */
    telegramLinkHash: text("telegram_link_hash"),
    telegramLinkExpires: timestamp("telegram_link_expires", { withTimezone: true }),
    /** Last Telegram update handled (so a retry or restart never runs a command twice). */
    telegramUpdateId: bigint("telegram_update_id", { mode: "number" }),
    /** Daily digest: "HH:mm" Dhaka, on these weekdays (0 = Sunday), plus days off when overdue. */
    digestTime: text("digest_time").notNull().default("09:00"),
    digestDays: smallint("digest_days")
      .array()
      .notNull()
      .default(sql`'{0,1,2,3,4}'::smallint[]`),
    digestWhenOverdue: boolean("digest_when_overdue").notNull().default(true),
    /** The Dhaka day the digest last went out (claimed by compare-and-set). */
    digestSentOn: date("digest_sent_on"),
    /** Alert kinds sent to Telegram (src/lib/telegram.ts ALERT_KINDS). */
    telegramAlerts: text("telegram_alerts")
      .array()
      .notNull()
      .default(sql`'{urgent_tasks,deadlines,invoices,leads,timers,webhooks}'::text[]`),
    /** Hold alerts 22:00–08:00 for the morning digest. */
    telegramQuiet: boolean("telegram_quiet").notNull().default(true),
  },
  (t) => [uniqueIndex("settings_owner_unique").on(t.ownerId), ownerPolicy("settings")],
).enableRLS();

export const leadSources = pgTable(
  "lead_sources",
  {
    ...baseColumns(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
  },
  (t) => [
    uniqueIndex("lead_sources_owner_name_unique").on(t.ownerId, sql`lower(${t.name})`),
    ownerPolicy("lead_sources"),
  ],
).enableRLS();

export const projectStatuses = pgTable(
  "project_statuses",
  {
    ...baseColumns(),
    name: text("name").notNull(),
    color: text("color").notNull().default("slate"),
    sortOrder: integer("sort_order").notNull().default(0),
    /** Closed statuses (Completed, Cancelled) don't count as active work. */
    isClosed: boolean("is_closed").notNull().default(false),
  },
  (t) => [
    uniqueIndex("project_statuses_owner_name_unique").on(t.ownerId, sql`lower(${t.name})`),
    ownerPolicy("project_statuses"),
  ],
).enableRLS();

/* ------------------------------------------------------------------ */
/* Clients                                                             */
/* ------------------------------------------------------------------ */

export const clients = pgTable(
  "clients",
  {
    ...baseColumns(),
    name: text("name").notNull(),
    company: text("company"),
    website: text("website"),
    email: text("email"),
    /** E.164, e.g. +447700900123 */
    phone: text("phone"),
    /** ISO 3166-1 alpha-2 of the phone's country code, checked against `country`. */
    phoneCountry: char("phone_country", { length: 2 }),
    /** ISO 3166-1 alpha-2 */
    country: char("country", { length: 2 }),
    /** IANA timezone, e.g. Europe/London */
    timezone: text("timezone"),
    leadSourceId: uuid("lead_source_id").references(() => leadSources.id, {
      onDelete: "set null",
    }),
    stage: clientStage("stage").notNull().default("new_lead"),
    lostReason: text("lost_reason"),
    expectedValueMinor: minor("expected_value_minor"),
    expectedCurrency: currency("expected_currency"),
    nextFollowUpAt: timestamp("next_follow_up_at", { withTimezone: true }),
    tags: text("tags")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Card order inside a pipeline column. */
    sortOrder: integer("sort_order").notNull().default(0),
    /** When the client last moved to Won / Lost (for "average time to close"). */
    wonAt: timestamp("won_at", { withTimezone: true }),
    lostAt: timestamp("lost_at", { withTimezone: true }),
    /** Fake data from `pnpm db:seed`; removed by `pnpm db:unseed`. */
    /** The CSV import that made this row (Undo import removes exactly these). */
    importBatchId: uuid("import_batch_id"),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    index("clients_owner_stage_idx").on(t.ownerId, t.stage),
    index("clients_follow_up_idx").on(t.ownerId, t.nextFollowUpAt),
    index("clients_email_idx").on(t.ownerId, sql`lower(${t.email})`),
    check("clients_lost_reason_required", sql`${t.stage} <> 'lost' OR ${t.lostReason} IS NOT NULL`),
    check(
      "clients_expected_value_pair",
      sql`(${t.expectedValueMinor} IS NULL) = (${t.expectedCurrency} IS NULL)`,
    ),
    ownerPolicy("clients"),
  ],
).enableRLS();

export const clientNotes = pgTable(
  "client_notes",
  {
    ...baseColumns(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
  },
  (t) => [
    index("client_notes_client_idx").on(t.clientId, t.createdAt),
    ownerPolicy("client_notes"),
  ],
).enableRLS();

/* ------------------------------------------------------------------ */
/* Projects and tasks                                                  */
/* ------------------------------------------------------------------ */

export const projects = pgTable(
  "projects",
  {
    ...baseColumns(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    serviceType: text("service_type"),
    pricingType: pricingType("pricing_type").notNull().default("fixed"),
    valueMinor: minor("value_minor"),
    currency: currency("currency").notNull().default("USD"),
    hourlyRateMinor: minor("hourly_rate_minor"),
    statusId: uuid("status_id").references(() => projectStatuses.id, { onDelete: "set null" }),
    paymentStatus: paymentStatus("payment_status").notNull().default("unpaid"),
    startDate: date("start_date"),
    deadline: date("deadline"),
    paymentDueDate: date("payment_due_date"),
    revisionsIncluded: integer("revisions_included").notNull().default(0),
    /** Price of one revision past the included ones, in the project's currency. */
    extraRevisionPriceMinor: minor("extra_revision_price_minor"),
    description: text("description"),
    /** Where the work came through (Upwork, Fiverr, Direct…); drives fee calculation in Phase 2. */
    sourcePlatform: text("source_platform"),
    /** Card order inside a status column. */
    sortOrder: integer("sort_order").notNull().default(0),
    /** The CSV import that made this row (Undo import removes exactly these). */
    importBatchId: uuid("import_batch_id"),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    index("projects_owner_status_idx").on(t.ownerId, t.statusId),
    index("projects_client_idx").on(t.clientId),
    index("projects_deadline_idx").on(t.ownerId, t.deadline),
    check("projects_revisions_nonnegative", sql`${t.revisionsIncluded} >= 0`),
    ownerPolicy("projects"),
  ],
).enableRLS();

export const tasks = pgTable(
  "tasks",
  {
    ...baseColumns(),
    /** Null for personal tasks. */
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    priority: taskPriority("priority").notNull().default("medium"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    status: taskStatus("status").notNull().default("todo"),
    sortOrder: integer("sort_order").notNull().default(0),
    isRecurring: boolean("is_recurring").notNull().default(false),
    /** RFC 5545 RRULE, e.g. FREQ=WEEKLY;BYDAY=SU */
    recurrenceRule: text("recurrence_rule"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    /** Pinned to My Day for this Dhaka date (YYYY-MM-DD). */
    myDayOn: date("my_day_on"),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    index("tasks_owner_due_idx").on(t.ownerId, t.dueAt),
    index("tasks_project_idx").on(t.projectId, t.sortOrder),
    check("tasks_recurrence_rule", sql`NOT ${t.isRecurring} OR ${t.recurrenceRule} IS NOT NULL`),
    ownerPolicy("tasks"),
  ],
).enableRLS();

export const checklistItems = pgTable(
  "checklist_items",
  {
    ...baseColumns(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    done: boolean("done").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    check("checklist_items_one_parent", sql`num_nonnulls(${t.projectId}, ${t.taskId}) = 1`),
    index("checklist_items_project_idx").on(t.projectId),
    index("checklist_items_task_idx").on(t.taskId),
    ownerPolicy("checklist_items"),
  ],
).enableRLS();

export const projectUpdates = pgTable(
  "project_updates",
  {
    ...baseColumns(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    type: projectUpdateType("type").notNull().default("update"),
  },
  (t) => [
    index("project_updates_project_idx").on(t.projectId, t.createdAt),
    ownerPolicy("project_updates"),
  ],
).enableRLS();

export const attachments = pgTable(
  "attachments",
  {
    ...baseColumns(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    url: text("url").notNull(),
  },
  (t) => [
    check("attachments_one_parent", sql`num_nonnulls(${t.projectId}, ${t.clientId}) = 1`),
    ownerPolicy("attachments"),
  ],
).enableRLS();

/* ------------------------------------------------------------------ */
/* Notifications and activity                                          */
/* ------------------------------------------------------------------ */

export const notifications = pgTable(
  "notifications",
  {
    ...baseColumns(),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    link: text("link"),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    readAt: timestamp("read_at", { withTimezone: true }),
    /** e.g. "task_due_today:<task id>:2026-12-17", so a reminder is created only once. */
    dedupeKey: text("dedupe_key"),
  },
  (t) => [
    uniqueIndex("notifications_dedupe_unique").on(t.ownerId, t.dedupeKey),
    index("notifications_unread_idx").on(t.ownerId, t.readAt, t.createdAt),
    ownerPolicy("notifications"),
  ],
).enableRLS();

export const activityLog = pgTable(
  "activity_log",
  {
    ...baseColumns(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    /** created, updated, deleted, restored, stage_changed, status_changed… */
    action: text("action").notNull(),
    field: text("field"),
    before: jsonb("before"),
    after: jsonb("after"),
    /** Human-readable line: "Client A: Opportunity → New lead" */
    summary: text("summary").notNull(),
    /** Where a change came from when not the app itself: "API: n8n", "Telegram", "Lead inbox: …". */
    source: text("source"),
  },
  (t) => [
    index("activity_log_entity_idx").on(t.entityType, t.entityId, t.createdAt),
    index("activity_log_owner_recent_idx").on(t.ownerId, t.createdAt),
    ownerPolicy("activity_log"),
  ],
).enableRLS();

/* ------------------------------------------------------------------ */
/* Money (Phase 2)                                                     */
/* ------------------------------------------------------------------ */

/** Daily exchange-rate cache: units of `quote` per 1 `base` on `day`. */
export const fxRates = pgTable(
  "fx_rates",
  {
    ...baseColumns(),
    day: date("day").notNull(),
    base: currency("base").notNull(),
    quote: currency("quote").notNull(),
    rate: rate("rate").notNull(),
    source: text("source").notNull(),
  },
  (t) => [
    uniqueIndex("fx_rates_unique").on(t.ownerId, t.day, t.base, t.quote),
    check("fx_rates_positive", sql`${t.rate} > 0`),
    ownerPolicy("fx_rates"),
  ],
).enableRLS();

/** Upwork 10%, Payoneer 2%…: editable, because platforms change fees. */
export const feeProfiles = pgTable(
  "fee_profiles",
  {
    ...baseColumns(),
    name: text("name").notNull(),
    kind: feeKind("kind").notNull(),
    /** Basis points: 10% = 1000, 0.5% = 50. */
    percentBp: integer("percent_bp").notNull().default(0),
    /** Fixed part, in the payment's currency. */
    fixedMinor: minor("fixed_minor")
      .notNull()
      .default(sql`0`),
    sortOrder: integer("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
  },
  (t) => [
    uniqueIndex("fee_profiles_owner_name_unique").on(t.ownerId, t.kind, sql`lower(${t.name})`),
    check("fee_profiles_percent_range", sql`${t.percentBp} BETWEEN 0 AND 10000`),
    check("fee_profiles_fixed_nonnegative", sql`${t.fixedMinor} >= 0`),
    ownerPolicy("fee_profiles"),
  ],
).enableRLS();

/** Payment instructions printed on invoices: "Payoneer (USD)", "Wise (GBP)", "Bank (BDT)". */
export const paymentProfiles = pgTable(
  "payment_profiles",
  {
    ...baseColumns(),
    name: text("name").notNull(),
    instructions: text("instructions").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
  },
  () => [ownerPolicy("payment_profiles")],
).enableRLS();

export const retainers = pgTable(
  "retainers",
  {
    ...baseColumns(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    description: text("description").notNull(),
    amountMinor: minor("amount_minor").notNull(),
    currency: currency("currency").notNull(),
    /** 1–28 so every month has the day. */
    dayOfMonth: smallint("day_of_month").notNull(),
    /** Next date a draft invoice is due to be created (Dhaka date). */
    nextOn: date("next_on").notNull(),
    active: boolean("active").notNull().default(true),
    paymentProfileId: uuid("payment_profile_id").references(() => paymentProfiles.id, {
      onDelete: "set null",
    }),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    index("retainers_owner_next_idx").on(t.ownerId, t.nextOn),
    check("retainers_day_range", sql`${t.dayOfMonth} BETWEEN 1 AND 28`),
    check("retainers_amount_positive", sql`${t.amountMinor} > 0`),
    ownerPolicy("retainers"),
  ],
).enableRLS();

/** Next invoice number per year: PIX-2027-001. One row per (owner, year), locked while numbering. */
export const invoiceCounters = pgTable(
  "invoice_counters",
  {
    ...baseColumns(),
    year: smallint("year").notNull(),
    last: integer("last").notNull().default(0),
  },
  (t) => [
    uniqueIndex("invoice_counters_unique").on(t.ownerId, t.year),
    ownerPolicy("invoice_counters"),
  ],
).enableRLS();

export const invoices = pgTable(
  "invoices",
  {
    ...baseColumns(),
    /** PIX-2027-001; drafts get their number when created, so the PDF never changes later. */
    number: text("number").notNull(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    retainerId: uuid("retainer_id").references(() => retainers.id, { onDelete: "set null" }),
    currency: currency("currency").notNull(),
    /** Stored status. "Overdue" is worked out from due_date, never stored. */
    status: invoiceStatus("status").notNull().default("draft"),
    issueDate: date("issue_date").notNull(),
    dueDate: date("due_date").notNull(),
    taxLabel: text("tax_label"),
    taxBp: integer("tax_bp").notNull().default(0),
    subtotalMinor: minor("subtotal_minor").notNull(),
    taxMinor: minor("tax_minor").notNull(),
    totalMinor: minor("total_minor").notNull(),
    /** FX snapshot on the issue date (BDT and reporting currency). */
    rateToBdt: rate("rate_to_bdt").notNull(),
    reportingCurrency: currency("reporting_currency").notNull(),
    rateToReporting: rate("rate_to_reporting").notNull(),
    rateManual: boolean("rate_manual").notNull().default(false),
    totalBdtMinor: minor("total_bdt_minor").notNull(),
    totalReportingMinor: minor("total_reporting_minor").notNull(),
    paymentProfileId: uuid("payment_profile_id").references(() => paymentProfiles.id, {
      onDelete: "set null",
    }),
    notes: text("notes"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    uniqueIndex("invoices_owner_number_unique").on(t.ownerId, t.number),
    index("invoices_owner_status_idx").on(t.ownerId, t.status, t.dueDate),
    index("invoices_client_idx").on(t.clientId),
    check("invoices_tax_range", sql`${t.taxBp} BETWEEN 0 AND 10000`),
    check("invoices_total", sql`${t.totalMinor} = ${t.subtotalMinor} + ${t.taxMinor}`),
    ownerPolicy("invoices"),
  ],
).enableRLS();

export const invoiceItems = pgTable(
  "invoice_items",
  {
    ...baseColumns(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    description: text("description").notNull(),
    /** Thousandths: 1000 = 1, 1500 = 1.5 (hours, later). */
    qtyMilli: integer("qty_milli").notNull().default(1000),
    unitMinor: minor("unit_minor").notNull(),
    amountMinor: minor("amount_minor").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    index("invoice_items_invoice_idx").on(t.invoiceId, t.sortOrder),
    check("invoice_items_qty_positive", sql`${t.qtyMilli} > 0`),
    ownerPolicy("invoice_items"),
  ],
).enableRLS();

export const payments = pgTable(
  "payments",
  {
    ...baseColumns(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    invoiceId: uuid("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
    receivedOn: date("received_on").notNull(),
    currency: currency("currency").notNull(),
    grossMinor: minor("gross_minor").notNull(),
    platformFeeMinor: minor("platform_fee_minor")
      .notNull()
      .default(sql`0`),
    withdrawalFeeMinor: minor("withdrawal_fee_minor")
      .notNull()
      .default(sql`0`),
    netMinor: minor("net_minor").notNull(),
    platformFeeId: uuid("platform_fee_id").references(() => feeProfiles.id, {
      onDelete: "set null",
    }),
    withdrawalFeeId: uuid("withdrawal_fee_id").references(() => feeProfiles.id, {
      onDelete: "set null",
    }),
    /** FX snapshot for received_on, or the rate you actually got (rate_manual). */
    rateToBdt: rate("rate_to_bdt").notNull(),
    reportingCurrency: currency("reporting_currency").notNull(),
    rateToReporting: rate("rate_to_reporting").notNull(),
    rateManual: boolean("rate_manual").notNull().default(false),
    grossBdtMinor: minor("gross_bdt_minor").notNull(),
    netBdtMinor: minor("net_bdt_minor").notNull(),
    grossReportingMinor: minor("gross_reporting_minor").notNull(),
    netReportingMinor: minor("net_reporting_minor").notNull(),
    method: text("method"),
    note: text("note"),
    /** The CSV import that made this row (Undo import removes exactly these). */
    importBatchId: uuid("import_batch_id"),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    index("payments_owner_received_idx").on(t.ownerId, t.receivedOn),
    index("payments_client_idx").on(t.clientId),
    index("payments_invoice_idx").on(t.invoiceId),
    check("payments_gross_positive", sql`${t.grossMinor} > 0`),
    check(
      "payments_net",
      sql`${t.netMinor} = ${t.grossMinor} - ${t.platformFeeMinor} - ${t.withdrawalFeeMinor} AND ${t.netMinor} >= 0`,
    ),
    ownerPolicy("payments"),
  ],
).enableRLS();

export const expenses = pgTable(
  "expenses",
  {
    ...baseColumns(),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    description: text("description").notNull(),
    category: expenseCategory("category").notNull().default("other"),
    spentOn: date("spent_on").notNull(),
    amountMinor: minor("amount_minor").notNull(),
    currency: currency("currency").notNull(),
    rateToBdt: rate("rate_to_bdt").notNull(),
    reportingCurrency: currency("reporting_currency").notNull(),
    rateToReporting: rate("rate_to_reporting").notNull(),
    rateManual: boolean("rate_manual").notNull().default(false),
    amountBdtMinor: minor("amount_bdt_minor").notNull(),
    amountReportingMinor: minor("amount_reporting_minor").notNull(),
    /** A monthly expense: on next_on, a copy is logged and next_on moves a month on. */
    repeatsMonthly: boolean("repeats_monthly").notNull().default(false),
    nextOn: date("next_on"),
    /** The repeating expense this entry was copied from. */
    repeatOfId: uuid("repeat_of_id"),
    note: text("note"),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    index("expenses_owner_spent_idx").on(t.ownerId, t.spentOn),
    index("expenses_client_idx").on(t.clientId),
    check("expenses_amount_positive", sql`${t.amountMinor} > 0`),
    check("expenses_repeat_next", sql`NOT ${t.repeatsMonthly} OR ${t.nextOn} IS NOT NULL`),
    ownerPolicy("expenses"),
  ],
).enableRLS();

/* ------------------------------------------------------------------ */
/* Delivery (Phase 3)                                                  */
/* ------------------------------------------------------------------ */

export const timeEntries = pgTable(
  "time_entries",
  {
    ...baseColumns(),
    /** Null for time on personal tasks or general admin. */
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    /** Null while the timer runs. */
    endedAt: timestamp("ended_at", { withTimezone: true }),
    /** Whole seconds, set when the entry ends. */
    seconds: integer("seconds"),
    note: text("note"),
    billable: boolean("billable").notNull().default(true),
    /** The invoice line this time was billed on; null = not billed yet. */
    invoiceItemId: uuid("invoice_item_id").references(() => invoiceItems.id, {
      onDelete: "set null",
    }),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    index("time_entries_owner_started_idx").on(t.ownerId, t.startedAt),
    index("time_entries_project_idx").on(t.projectId),
    index("time_entries_invoice_item_idx").on(t.invoiceItemId),
    /** At most one running timer. */
    uniqueIndex("time_entries_one_running")
      .on(t.ownerId)
      .where(sql`${t.endedAt} IS NULL AND ${t.deletedAt} IS NULL`),
    check(
      "time_entries_end",
      sql`(${t.endedAt} IS NULL AND ${t.seconds} IS NULL) OR (${t.endedAt} >= ${t.startedAt} AND ${t.seconds} >= 0)`,
    ),
    ownerPolicy("time_entries"),
  ],
).enableRLS();

export const revisions = pgTable(
  "revisions",
  {
    ...baseColumns(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    requestedOn: date("requested_on").notNull(),
    description: text("description").notNull(),
    /** Off for fixes of your own mistakes: they don't use up an included revision. */
    countsAgainstIncluded: boolean("counts_against_included").notNull().default(true),
    invoiceItemId: uuid("invoice_item_id").references(() => invoiceItems.id, {
      onDelete: "set null",
    }),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [index("revisions_project_idx").on(t.projectId, t.requestedOn), ownerPolicy("revisions")],
).enableRLS();

export const projectTemplates = pgTable(
  "project_templates",
  {
    ...baseColumns(),
    name: text("name").notNull(),
    serviceType: text("service_type"),
    pricingType: pricingType("pricing_type").notNull().default("fixed"),
    valueMinor: minor("value_minor"),
    currency: currency("currency").notNull().default("USD"),
    hourlyRateMinor: minor("hourly_rate_minor"),
    revisionsIncluded: integer("revisions_included").notNull().default(0),
    extraRevisionPriceMinor: minor("extra_revision_price_minor"),
    description: text("description"),
    /** [{ title, priority, dueAfterDays }], validated by Zod (src/lib/validation/templates.ts). */
    tasks: jsonb("tasks")
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Project checklist lines. */
    checklist: jsonb("checklist")
      .notNull()
      .default(sql`'[]'::jsonb`),
  },
  (t) => [index("project_templates_owner_idx").on(t.ownerId), ownerPolicy("project_templates")],
).enableRLS();

export const vaultEntries = pgTable(
  "vault_entries",
  {
    ...baseColumns(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(),
    /** Account / container / property ID. Not secret. */
    accountRef: text("account_ref"),
    accessLevel: text("access_level"),
    grantedOn: date("granted_on"),
    revokedOn: date("revoked_on"),
    /** AES-256-GCM, "v1.<nonce>.<ciphertext+tag>" in base64url (src/server/vault-crypto.ts). */
    secretCipher: text("secret_cipher"),
    notesCipher: text("notes_cipher"),
    /** A short label for the secret, e.g. "API key" (not secret). */
    secretLabel: text("secret_label"),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [index("vault_entries_client_idx").on(t.clientId), ownerPolicy("vault_entries")],
).enableRLS();

export const backups = pgTable(
  "backups",
  {
    ...baseColumns(),
    /** auto (daily) or manual. */
    kind: text("kind").notNull(),
    /** Path in the private "backups" Storage bucket. */
    path: text("path").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    rowCounts: jsonb("row_counts").notNull(),
  },
  (t) => [index("backups_owner_idx").on(t.ownerId, t.createdAt), ownerPolicy("backups")],
).enableRLS();

/* ------------------------------------------------------------------ */
/* Automation (Phase 4)                                                */
/* ------------------------------------------------------------------ */

/** Personal API keys. Only a SHA-256 hash is stored; the key is shown once when created. */
export const apiKeys = pgTable(
  "api_keys",
  {
    ...baseColumns(),
    name: text("name").notNull(),
    /** The key's first characters ("pdk_AbCd1234"), to tell keys apart. Not secret. */
    prefix: text("prefix").notNull(),
    /** Hex SHA-256 of the whole key. */
    hash: text("hash").notNull(),
    /** "<resource>:<read|write>", e.g. "tasks:write". Write includes read. */
    scopes: text("scopes")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("api_keys_hash_idx").on(t.hash),
    index("api_keys_owner_idx").on(t.ownerId, t.createdAt),
    ownerPolicy("api_keys"),
  ],
).enableRLS();

/** Where PixDesk sends events. The signing secret is encrypted like vault secrets. */
export const webhookEndpoints = pgTable(
  "webhook_endpoints",
  {
    ...baseColumns(),
    name: text("name").notNull(),
    url: text("url").notNull(),
    /** Event types, e.g. ["payment.received"]. */
    events: text("events")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** "v<version>.<nonce>.<ct>" with AAD "<endpoint id>:webhook_secret". */
    secretCipher: text("secret_cipher").notNull(),
    active: boolean("active").notNull().default(true),
    /** First failure since the last success; cleared on success. */
    failingSince: timestamp("failing_since", { withTimezone: true }),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
  },
  (t) => [index("webhook_endpoints_owner_idx").on(t.ownerId), ownerPolicy("webhook_endpoints")],
).enableRLS();

/**
 * Outbox: one row per event, written in the same transaction as the change (see logActivity).
 * The dispatcher freezes the object into `data` and makes one delivery per subscribed endpoint.
 */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    ...baseColumns(),
    type: text("type").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    previous: jsonb("previous"),
    data: jsonb("data"),
    /** For events that must fire once (task.overdue:<task>:<due>). */
    dedupeKey: text("dedupe_key"),
    fannedOutAt: timestamp("fanned_out_at", { withTimezone: true }),
    /** A dispatcher is working on it until then (if it dies, another picks it up after). */
    claimedUntil: timestamp("claimed_until", { withTimezone: true }),
  },
  (t) => [
    index("webhook_events_pending_idx").on(t.fannedOutAt, t.createdAt),
    uniqueIndex("webhook_events_dedupe_unique").on(t.ownerId, t.dedupeKey),
    ownerPolicy("webhook_events"),
  ],
).enableRLS();

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    ...baseColumns(),
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => webhookEndpoints.id, { onDelete: "cascade" }),
    /** Null for test pings. */
    eventId: uuid("event_id").references(() => webhookEvents.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    /** pending, delivered or failed. */
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    lastStatus: integer("last_status"),
    lastError: text("last_error"),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("webhook_deliveries_endpoint_event_unique").on(t.endpointId, t.eventId),
    index("webhook_deliveries_due_idx").on(t.status, t.nextAttemptAt),
    index("webhook_deliveries_endpoint_idx").on(t.endpointId, t.createdAt),
    check("webhook_deliveries_status", sql`${t.status} in ('pending', 'delivered', 'failed')`),
    ownerPolicy("webhook_deliveries"),
  ],
).enableRLS();

/**
 * Secret links that need no sign-in: a lead inbox (website form, Calendly, n8n post new leads
 * to it) or the calendar feed. Only a hash of the token is stored; the link is shown once.
 */
export const inboundLinks = pgTable(
  "inbound_links",
  {
    ...baseColumns(),
    /** "lead" or "calendar". */
    purpose: text("purpose").notNull(),
    name: text("name").notNull(),
    /** First characters of the token, to tell links apart. Not secret. */
    prefix: text("prefix").notNull(),
    /** Hex SHA-256 of the token. */
    tokenHash: text("token_hash").notNull(),
    /** Lead links: the lead source new clients get (unless the post names one). */
    leadSourceId: uuid("lead_source_id").references(() => leadSources.id, {
      onDelete: "set null",
    }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("inbound_links_token_idx").on(t.tokenHash),
    index("inbound_links_owner_idx").on(t.ownerId, t.purpose),
    check("inbound_links_purpose", sql`${t.purpose} in ('lead', 'calendar')`),
    ownerPolicy("inbound_links"),
  ],
).enableRLS();

/** Bell reminders already sent to Telegram (or held for quiet hours): each is sent once. */
export const telegramAlerts = pgTable(
  "telegram_alerts",
  {
    ...baseColumns(),
    notificationId: uuid("notification_id")
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    messageId: bigint("message_id", { mode: "number" }),
    /** Quiet hours: not sent, left for the digest. */
    held: boolean("held").notNull().default(false),
  },
  (t) => [
    uniqueIndex("telegram_alerts_notification_unique").on(t.notificationId),
    ownerPolicy("telegram_alerts"),
  ],
).enableRLS();

/** A Telegram action waiting for a button tap (e.g. /paid's Confirm). Expires after an hour. */
export const telegramPending = pgTable(
  "telegram_pending",
  {
    ...baseColumns(),
    kind: text("kind").notNull(),
    payload: jsonb("payload").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    doneAt: timestamp("done_at", { withTimezone: true }),
  },
  (t) => [
    index("telegram_pending_owner_idx").on(t.ownerId, t.createdAt),
    ownerPolicy("telegram_pending"),
  ],
).enableRLS();

/** One CSV import: what it made, so it can be undone (Settings → Data → Import). */
export const importBatches = pgTable(
  "import_batches",
  {
    ...baseColumns(),
    /** clients, projects or payments. */
    kind: text("kind").notNull(),
    fileName: text("file_name").notNull(),
    imported: integer("imported").notNull(),
    skipped: integer("skipped").notNull(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
  },
  (t) => [
    index("import_batches_owner_idx").on(t.ownerId, t.createdAt),
    ownerPolicy("import_batches"),
  ],
).enableRLS();
