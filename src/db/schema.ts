import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  customType,
  date,
  datetime,
  decimal,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  smallint,
  text,
  tinyint,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

/*
 * MariaDB 10.11 on cPanel (utf8mb4). Every query filters by owner_id: the app is the only way in,
 * there is no public database API. Times are DATETIME(3) in UTC (each connection sets UTC; Drizzle
 * reads them as UTC). Days are DATE as "YYYY-MM-DD" text. Money is BIGINT minor units.
 */

/* ------------------------------------------------------------------ */
/* Shared column helpers                                               */
/* ------------------------------------------------------------------ */

/** UUIDs made by the app (rows keep their ids across backups and the move from Postgres). */
const uuid = (name: string) => char(name, { length: 36 });
const id = () =>
  uuid("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
/** UTC instant, millisecond precision (matches JavaScript dates exactly). */
const ts = (name: string) => datetime(name, { mode: "date", fsp: 3 });
const day = (name: string) => date(name, { mode: "string" });
const now = sql`CURRENT_TIMESTAMP(3)`;

/**
 * JSON column (MariaDB stores it as checked text). Written as JSON text; read as mysql2 hands
 * it over, already parsed (MariaDB marks the column's format as json). Parsing again would turn
 * a stored JSON string such as "proposal_sent" into an error.
 */
const json = customType<{ data: unknown; driverData: unknown }>({
  dataType: () => "json",
  toDriver: (value) => JSON.stringify(value),
  fromDriver: (value) => value,
});

/** The one person who can sign in. Its id is every row's owner_id. */
export const users = mysqlTable(
  "users",
  {
    id: uuid("id").primaryKey(),
    email: varchar("email", { length: 254 }).notNull(),
    /** bcrypt ("$2a$…"/"$2b$…"). Null until a password is set (pnpm owner:create). */
    passwordHash: varchar("password_hash", { length: 100 }),
    passwordChangedAt: ts("password_changed_at"),
    createdAt: ts("created_at").notNull().default(now),
    updatedAt: ts("updated_at")
      .notNull()
      .default(now)
      .$onUpdate(() => new Date()),
  },
  (t) => [uniqueIndex("users_email_unique").on(t.email)],
);

/**
 * Authenticator apps (TOTP). The key is encrypted with VAULT_KEY (AAD "<id>:totp"). A row with
 * no verified_at is a setup that hasn't been confirmed with a code yet. last_used_step stops a
 * code from being used twice. Sign-in data: not backed up, not in Trash (removing is immediate).
 */
export const authFactors = mysqlTable(
  "auth_factors",
  {
    id: id(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 60 }).notNull(),
    secretCipher: text("secret_cipher").notNull(),
    verifiedAt: ts("verified_at"),
    lastUsedStep: int("last_used_step"),
    lastUsedAt: ts("last_used_at"),
    createdAt: ts("created_at").notNull().default(now),
    updatedAt: ts("updated_at")
      .notNull()
      .default(now)
      .$onUpdate(() => new Date()),
  },
  (t) => [uniqueIndex("auth_factors_owner_name_unique").on(t.ownerId, t.name)],
);

/**
 * Signed-in devices. The cookie holds a random token; only its SHA-256 is stored here. stage:
 * "mfa" (password done, code next), "setup-2fa" (password done, no authenticator yet), "ok".
 */
export const sessions = mysqlTable(
  "sessions",
  {
    id: id(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    stage: mysqlEnum("stage", ["mfa", "setup-2fa", "ok"]).notNull(),
    /** The authenticator that finished this sign-in. */
    factorId: uuid("factor_id"),
    failedCodes: tinyint("failed_codes").notNull().default(0),
    userAgent: varchar("user_agent", { length: 255 }),
    createdAt: ts("created_at").notNull().default(now),
    lastSeenAt: ts("last_seen_at").notNull().default(now),
  },
  (t) => [
    uniqueIndex("sessions_token_unique").on(t.tokenHash),
    index("sessions_owner_idx").on(t.ownerId),
  ],
);

/**
 * Attempt counts for signing in (src/server/limits.ts). No owner: they are counted before anyone is
 * signed in. `count` must stay before `reset_at` (see hitLimits). Never backed up.
 */
export const rateLimits = mysqlTable("rate_limits", {
  key: varchar("key_name", { length: 80 }).primaryKey(),
  count: int("count").notNull(),
  resetAt: ts("reset_at").notNull(),
});

/**
 * Every table: uuid id, owner_id (the user), timestamps (UTC), and deleted_at for soft delete
 * (Trash keeps rows for 30 days).
 */
const baseColumns = () => ({
  id: id(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: ts("created_at").notNull().default(now),
  updatedAt: ts("updated_at")
    .notNull()
    .default(now)
    .$onUpdate(() => new Date()),
  deletedAt: ts("deleted_at"),
});

/** Money columns: integer minor units + ISO currency. */
const minor = (name: string) => bigint(name, { mode: "bigint" });
const currency = (name: string) => char(name, { length: 3 });
/** Exchange rates: exact decimals (never floats), read as strings. */
const rate = (name: string) => decimal(name, { precision: 20, scale: 10 });

/* ------------------------------------------------------------------ */
/* Enums (the value lists; columns use mysqlEnum)                      */
/* ------------------------------------------------------------------ */

const values = <const T extends readonly [string, ...string[]]>(enumValues: T) => ({ enumValues });

export const clientStage = values(["new_lead", "opportunity", "proposal_sent", "won", "lost"]);
export const pricingType = values(["fixed", "hourly", "retainer"]);
export const paymentStatus = values(["unpaid", "partially_paid", "paid", "not_applicable"]);
export const taskPriority = values(["low", "medium", "high", "urgent"]);
export const taskStatus = values(["todo", "doing", "done"]);
export const feeKind = values(["platform", "withdrawal"]);
export const invoiceStatus = values(["draft", "sent", "partially_paid", "paid", "void"]);
export const expenseCategory = values(["tools", "hosting", "ads", "subscriptions", "other"]);
export const projectUpdateType = values(["update", "client_feedback", "revision_request"]);

/* ------------------------------------------------------------------ */
/* Settings and configurable lists                                     */
/* ------------------------------------------------------------------ */

export const settings = mysqlTable(
  "settings",
  {
    ...baseColumns(),
    timezone: varchar("timezone", { length: 64 }).notNull().default("Asia/Dhaka"),
    /** 0 = Sunday … 6 = Saturday. Default Sunday–Thursday. */
    workDays: json("work_days").$type<number[]>().notNull().default([0, 1, 2, 3, 4]),
    reportingCurrency: currency("reporting_currency").notNull().default("USD"),
    invoicePrefix: varchar("invoice_prefix", { length: 10 }).notNull().default("PIX"),
    businessName: varchar("business_name", { length: 120 }).notNull().default("PixGads"),
    businessEmail: varchar("business_email", { length: 254 }),
    businessWebsite: varchar("business_website", { length: 500 }).default("https://pixgads.com"),
    /** Last time due/overdue notifications were generated; throttles the check. */
    notificationsSyncedAt: ts("notifications_synced_at"),
    /** Invoice branding (Phase 2). Empty fields are left off the PDF. */
    businessAddress: text("business_address"),
    logoUrl: varchar("logo_url", { length: 500 }),
    taxId: varchar("tax_id", { length: 60 }),
    invoiceDueDays: smallint("invoice_due_days").notNull().default(14),
    invoiceFooter: text("invoice_footer"),
    defaultPaymentProfileId: uuid("default_payment_profile_id"),
    /** Phase 3: working minutes per work day, for capacity (360 = 6 h). */
    workMinutesPerDay: smallint("work_minutes_per_day").notNull().default(360),
    /** Dhaka day of the last automatic backup. */
    backupTakenOn: day("backup_taken_on"),
    /** M3: Dhaka day the last weekly off-site copy (encrypted, by Telegram) went out. */
    offsiteSentOn: day("offsite_sent_on"),
    /** The starter project templates were added once (deleting them doesn't bring them back). */
    templatesSeeded: boolean("templates_seeded").notNull().default(false),
    /** Phase 4: when the background scheduler last ran (Settings shows it). */
    tickedAt: ts("ticked_at"),
    /** Phase 4: the one Telegram chat the bot answers (set by /start <code>). */
    telegramChatId: varchar("telegram_chat_id", { length: 32 }),
    /** Hash of the one-time /start code, and when it stops working. */
    telegramLinkHash: char("telegram_link_hash", { length: 64 }),
    telegramLinkExpires: ts("telegram_link_expires"),
    /** Last Telegram update handled (so a retry or restart never runs a command twice). */
    telegramUpdateId: bigint("telegram_update_id", { mode: "number" }),
    /** Daily digest: "HH:mm" Dhaka, on these weekdays (0 = Sunday), plus days off when overdue. */
    digestTime: varchar("digest_time", { length: 5 }).notNull().default("09:00"),
    digestDays: json("digest_days").$type<number[]>().notNull().default([0, 1, 2, 3, 4]),
    digestWhenOverdue: boolean("digest_when_overdue").notNull().default(true),
    /** The Dhaka day the digest last went out (claimed by compare-and-set). */
    digestSentOn: day("digest_sent_on"),
    /** Alert kinds sent to Telegram (src/lib/telegram.ts ALERT_KINDS). */
    telegramAlerts: json("telegram_alerts")
      .$type<string[]>()
      .notNull()
      .default(["urgent_tasks", "deadlines", "invoices", "leads", "timers", "webhooks"]),
    /** Hold alerts 22:00–08:00 for the morning digest. */
    telegramQuiet: boolean("telegram_quiet").notNull().default(true),
  },
  (t) => [uniqueIndex("settings_owner_unique").on(t.ownerId)],
);

export const leadSources = mysqlTable(
  "lead_sources",
  {
    ...baseColumns(),
    /** Unique per owner, case-insensitively (utf8mb4_unicode_ci). */
    name: varchar("name", { length: 120 }).notNull(),
    sortOrder: int("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
  },
  (t) => [uniqueIndex("lead_sources_owner_name_unique").on(t.ownerId, t.name)],
);

export const projectStatuses = mysqlTable(
  "project_statuses",
  {
    ...baseColumns(),
    name: varchar("name", { length: 60 }).notNull(),
    color: varchar("color", { length: 20 }).notNull().default("slate"),
    sortOrder: int("sort_order").notNull().default(0),
    /** Closed statuses (Completed, Cancelled) don't count as active work. */
    isClosed: boolean("is_closed").notNull().default(false),
  },
  (t) => [uniqueIndex("project_statuses_owner_name_unique").on(t.ownerId, t.name)],
);

/* ------------------------------------------------------------------ */
/* Clients                                                             */
/* ------------------------------------------------------------------ */

export const clients = mysqlTable(
  "clients",
  {
    ...baseColumns(),
    name: varchar("name", { length: 200 }).notNull(),
    company: varchar("company", { length: 200 }),
    website: varchar("website", { length: 500 }),
    email: varchar("email", { length: 254 }),
    /** E.164, e.g. +447700900123 */
    phone: varchar("phone", { length: 40 }),
    /** ISO 3166-1 alpha-2 of the phone's country code, checked against `country`. */
    phoneCountry: char("phone_country", { length: 2 }),
    /** ISO 3166-1 alpha-2 */
    country: char("country", { length: 2 }),
    /** IANA timezone, e.g. Europe/London */
    timezone: varchar("timezone", { length: 64 }),
    leadSourceId: uuid("lead_source_id").references(() => leadSources.id, {
      onDelete: "set null",
    }),
    stage: mysqlEnum("stage", clientStage.enumValues).notNull().default("new_lead"),
    lostReason: text("lost_reason"),
    expectedValueMinor: minor("expected_value_minor"),
    expectedCurrency: currency("expected_currency"),
    nextFollowUpAt: ts("next_follow_up_at"),
    tags: json("tags").$type<string[]>().notNull().default([]),
    /** Card order inside a pipeline column. */
    sortOrder: int("sort_order").notNull().default(0),
    /** When the client last moved to Won / Lost (set by a trigger, for "average time to close"). */
    wonAt: ts("won_at"),
    lostAt: ts("lost_at"),
    /** The CSV import that made this row (Undo import removes exactly these). */
    importBatchId: uuid("import_batch_id"),
    /** Fake data from `pnpm db:seed`; removed by `pnpm db:unseed`. */
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    index("clients_owner_stage_idx").on(t.ownerId, t.stage),
    index("clients_follow_up_idx").on(t.ownerId, t.nextFollowUpAt),
    index("clients_email_idx").on(t.ownerId, t.email),
    check("clients_lost_reason_required", sql`${t.stage} <> 'lost' OR ${t.lostReason} IS NOT NULL`),
    check(
      "clients_expected_value_pair",
      sql`(${t.expectedValueMinor} IS NULL) = (${t.expectedCurrency} IS NULL)`,
    ),
  ],
);

export const clientNotes = mysqlTable(
  "client_notes",
  {
    ...baseColumns(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
  },
  (t) => [index("client_notes_client_idx").on(t.clientId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Projects and tasks                                                  */
/* ------------------------------------------------------------------ */

export const projects = mysqlTable(
  "projects",
  {
    ...baseColumns(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "restrict" }),
    title: varchar("title", { length: 200 }).notNull(),
    serviceType: varchar("service_type", { length: 100 }),
    pricingType: mysqlEnum("pricing_type", pricingType.enumValues).notNull().default("fixed"),
    valueMinor: minor("value_minor"),
    currency: currency("currency").notNull().default("USD"),
    hourlyRateMinor: minor("hourly_rate_minor"),
    statusId: uuid("status_id").references(() => projectStatuses.id, { onDelete: "set null" }),
    paymentStatus: mysqlEnum("payment_status", paymentStatus.enumValues)
      .notNull()
      .default("unpaid"),
    startDate: day("start_date"),
    deadline: day("deadline"),
    paymentDueDate: day("payment_due_date"),
    revisionsIncluded: int("revisions_included").notNull().default(0),
    /** Price of one revision past the included ones, in the project's currency. */
    extraRevisionPriceMinor: minor("extra_revision_price_minor"),
    description: text("description"),
    /** Where the work came through (Upwork, Fiverr, Direct…); drives fee calculation. */
    sourcePlatform: varchar("source_platform", { length: 60 }),
    /** Card order inside a status column. */
    sortOrder: int("sort_order").notNull().default(0),
    /** The CSV import that made this row (Undo import removes exactly these). */
    importBatchId: uuid("import_batch_id"),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    index("projects_owner_status_idx").on(t.ownerId, t.statusId),
    index("projects_client_idx").on(t.clientId),
    index("projects_deadline_idx").on(t.ownerId, t.deadline),
    check("projects_revisions_nonnegative", sql`${t.revisionsIncluded} >= 0`),
  ],
);

export const tasks = mysqlTable(
  "tasks",
  {
    ...baseColumns(),
    /** Null for personal tasks. */
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 255 }).notNull(),
    priority: mysqlEnum("priority", taskPriority.enumValues).notNull().default("medium"),
    dueAt: ts("due_at"),
    status: mysqlEnum("status", taskStatus.enumValues).notNull().default("todo"),
    sortOrder: int("sort_order").notNull().default(0),
    isRecurring: boolean("is_recurring").notNull().default(false),
    /** RFC 5545 RRULE, e.g. FREQ=WEEKLY;BYDAY=SU */
    recurrenceRule: varchar("recurrence_rule", { length: 200 }),
    completedAt: ts("completed_at"),
    /** Pinned to My Day for this Dhaka date (YYYY-MM-DD). */
    myDayOn: day("my_day_on"),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    index("tasks_owner_due_idx").on(t.ownerId, t.dueAt),
    index("tasks_project_idx").on(t.projectId, t.sortOrder),
    check("tasks_recurrence_rule", sql`NOT ${t.isRecurring} OR ${t.recurrenceRule} IS NOT NULL`),
  ],
);

export const checklistItems = mysqlTable(
  "checklist_items",
  {
    ...baseColumns(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "cascade" }),
    text: varchar("text", { length: 500 }).notNull(),
    done: boolean("done").notNull().default(false),
    sortOrder: int("sort_order").notNull().default(0),
  },
  (t) => [
    check(
      "checklist_items_one_parent",
      sql`(${t.projectId} IS NOT NULL) + (${t.taskId} IS NOT NULL) = 1`,
    ),
    index("checklist_items_project_idx").on(t.projectId),
    index("checklist_items_task_idx").on(t.taskId),
  ],
);

export const projectUpdates = mysqlTable(
  "project_updates",
  {
    ...baseColumns(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    type: mysqlEnum("type", projectUpdateType.enumValues).notNull().default("update"),
  },
  (t) => [index("project_updates_project_idx").on(t.projectId, t.createdAt)],
);

export const attachments = mysqlTable(
  "attachments",
  {
    ...baseColumns(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "cascade" }),
    label: varchar("label", { length: 200 }).notNull(),
    url: varchar("url", { length: 1000 }).notNull(),
  },
  (t) => [
    check(
      "attachments_one_parent",
      sql`(${t.projectId} IS NOT NULL) + (${t.clientId} IS NOT NULL) = 1`,
    ),
  ],
);

/* ------------------------------------------------------------------ */
/* Notifications and activity                                          */
/* ------------------------------------------------------------------ */

export const notifications = mysqlTable(
  "notifications",
  {
    ...baseColumns(),
    type: varchar("type", { length: 40 }).notNull(),
    title: varchar("title", { length: 500 }).notNull(),
    body: text("body"),
    link: varchar("link", { length: 500 }),
    entityType: varchar("entity_type", { length: 40 }),
    entityId: uuid("entity_id"),
    readAt: ts("read_at"),
    /** e.g. "task_due_today:<task id>:2026-12-17", so a reminder is created only once. */
    dedupeKey: varchar("dedupe_key", { length: 255 }),
  },
  (t) => [
    uniqueIndex("notifications_dedupe_unique").on(t.ownerId, t.dedupeKey),
    index("notifications_unread_idx").on(t.ownerId, t.readAt, t.createdAt),
  ],
);

export const activityLog = mysqlTable(
  "activity_log",
  {
    ...baseColumns(),
    entityType: varchar("entity_type", { length: 40 }).notNull(),
    entityId: uuid("entity_id").notNull(),
    /** created, updated, deleted, restored, stage_changed, status_changed… */
    action: varchar("action", { length: 40 }).notNull(),
    field: text("field"),
    before: json("before"),
    after: json("after"),
    /** Human-readable line: "Client A: Opportunity → New lead" */
    summary: text("summary").notNull(),
    /** Where a change came from when not the app itself: "API: n8n", "Telegram", "Lead inbox: …". */
    source: varchar("source", { length: 200 }),
  },
  (t) => [
    index("activity_log_entity_idx").on(t.entityType, t.entityId, t.createdAt),
    index("activity_log_owner_recent_idx").on(t.ownerId, t.createdAt),
  ],
);

/* ------------------------------------------------------------------ */
/* Money (Phase 2)                                                     */
/* ------------------------------------------------------------------ */

/** Daily exchange-rate cache: units of `quote` per 1 `base` on `day`. */
export const fxRates = mysqlTable(
  "fx_rates",
  {
    ...baseColumns(),
    day: day("day").notNull(),
    base: currency("base").notNull(),
    quote: currency("quote").notNull(),
    rate: rate("rate").notNull(),
    source: varchar("source", { length: 60 }).notNull(),
  },
  (t) => [
    uniqueIndex("fx_rates_unique").on(t.ownerId, t.day, t.base, t.quote),
    check("fx_rates_positive", sql`${t.rate} > 0`),
  ],
);

/** Upwork 10%, Payoneer 2%…: editable, because platforms change fees. */
export const feeProfiles = mysqlTable(
  "fee_profiles",
  {
    ...baseColumns(),
    name: varchar("name", { length: 60 }).notNull(),
    kind: mysqlEnum("kind", feeKind.enumValues).notNull(),
    /** Basis points: 10% = 1000, 0.5% = 50. */
    percentBp: int("percent_bp").notNull().default(0),
    /** Fixed part, in the payment's currency. */
    fixedMinor: minor("fixed_minor")
      .notNull()
      .default(sql`0`),
    sortOrder: int("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
  },
  (t) => [
    uniqueIndex("fee_profiles_owner_name_unique").on(t.ownerId, t.kind, t.name),
    check("fee_profiles_percent_range", sql`${t.percentBp} BETWEEN 0 AND 10000`),
    check("fee_profiles_fixed_nonnegative", sql`${t.fixedMinor} >= 0`),
  ],
);

/** Payment instructions printed on invoices: "Payoneer (USD)", "Wise (GBP)", "Bank (BDT)". */
export const paymentProfiles = mysqlTable("payment_profiles", {
  ...baseColumns(),
  name: varchar("name", { length: 60 }).notNull(),
  instructions: text("instructions").notNull(),
  sortOrder: int("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
});

export const retainers = mysqlTable(
  "retainers",
  {
    ...baseColumns(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    description: varchar("description", { length: 500 }).notNull(),
    amountMinor: minor("amount_minor").notNull(),
    currency: currency("currency").notNull(),
    /** 1–28 so every month has the day. */
    dayOfMonth: smallint("day_of_month").notNull(),
    /** Next date a draft invoice is due to be created (Dhaka date). */
    nextOn: day("next_on").notNull(),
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
  ],
);

/** Next invoice number per year: PIX-2027-001. One row per (owner, year), locked while numbering. */
export const invoiceCounters = mysqlTable(
  "invoice_counters",
  {
    ...baseColumns(),
    year: smallint("year").notNull(),
    last: int("last").notNull().default(0),
  },
  (t) => [uniqueIndex("invoice_counters_unique").on(t.ownerId, t.year)],
);

export const invoices = mysqlTable(
  "invoices",
  {
    ...baseColumns(),
    /** PIX-2027-001; drafts get their number when created, so the PDF never changes later. */
    number: varchar("number", { length: 40 }).notNull(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    retainerId: uuid("retainer_id").references(() => retainers.id, { onDelete: "set null" }),
    currency: currency("currency").notNull(),
    /** Stored status. "Overdue" is worked out from due_date, never stored. */
    status: mysqlEnum("status", invoiceStatus.enumValues).notNull().default("draft"),
    issueDate: day("issue_date").notNull(),
    dueDate: day("due_date").notNull(),
    taxLabel: varchar("tax_label", { length: 60 }),
    taxBp: int("tax_bp").notNull().default(0),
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
    sentAt: ts("sent_at"),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [
    uniqueIndex("invoices_owner_number_unique").on(t.ownerId, t.number),
    index("invoices_owner_status_idx").on(t.ownerId, t.status, t.dueDate),
    index("invoices_client_idx").on(t.clientId),
    check("invoices_tax_range", sql`${t.taxBp} BETWEEN 0 AND 10000`),
    check("invoices_total", sql`${t.totalMinor} = ${t.subtotalMinor} + ${t.taxMinor}`),
  ],
);

export const invoiceItems = mysqlTable(
  "invoice_items",
  {
    ...baseColumns(),
    invoiceId: uuid("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    description: varchar("description", { length: 500 }).notNull(),
    /** Thousandths: 1000 = 1, 1500 = 1.5. */
    qtyMilli: int("qty_milli").notNull().default(1000),
    unitMinor: minor("unit_minor").notNull(),
    amountMinor: minor("amount_minor").notNull(),
    sortOrder: int("sort_order").notNull().default(0),
  },
  (t) => [
    index("invoice_items_invoice_idx").on(t.invoiceId, t.sortOrder),
    check("invoice_items_qty_positive", sql`${t.qtyMilli} > 0`),
  ],
);

export const payments = mysqlTable(
  "payments",
  {
    ...baseColumns(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    invoiceId: uuid("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
    receivedOn: day("received_on").notNull(),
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
    method: varchar("method", { length: 60 }),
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
  ],
);

export const expenses = mysqlTable(
  "expenses",
  {
    ...baseColumns(),
    clientId: uuid("client_id").references(() => clients.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "set null" }),
    description: varchar("description", { length: 500 }).notNull(),
    category: mysqlEnum("category", expenseCategory.enumValues).notNull().default("other"),
    spentOn: day("spent_on").notNull(),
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
    nextOn: day("next_on"),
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
  ],
);

/* ------------------------------------------------------------------ */
/* Delivery (Phase 3)                                                  */
/* ------------------------------------------------------------------ */

export const timeEntries = mysqlTable(
  "time_entries",
  {
    ...baseColumns(),
    /** Null for time on personal tasks or general admin. */
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    startedAt: ts("started_at").notNull(),
    /** Null while the timer runs. */
    endedAt: ts("ended_at"),
    /** Whole seconds, set when the entry ends. */
    seconds: int("seconds"),
    note: text("note"),
    billable: boolean("billable").notNull().default(true),
    /** The invoice line this time was billed on; null = not billed yet. */
    invoiceItemId: uuid("invoice_item_id").references(() => invoiceItems.id, {
      onDelete: "set null",
    }),
    isDemo: boolean("is_demo").notNull().default(false),
    /**
     * 1 while this is the running timer (no end, not in Trash), else NULL. The unique index on
     * (owner_id, is_running) allows one running timer per owner: NULLs never clash. (MySQL has no
     * partial indexes, and MariaDB won't index a text expression here, hence a number.)
     */
    isRunning: tinyint("is_running").generatedAlwaysAs(
      sql`(if(ended_at is null and deleted_at is null, 1, null))`,
      { mode: "stored" },
    ),
  },
  (t) => [
    index("time_entries_owner_started_idx").on(t.ownerId, t.startedAt),
    index("time_entries_project_idx").on(t.projectId),
    index("time_entries_invoice_item_idx").on(t.invoiceItemId),
    uniqueIndex("time_entries_one_running").on(t.ownerId, t.isRunning),
    check(
      "time_entries_end",
      sql`(${t.endedAt} IS NULL AND ${t.seconds} IS NULL) OR (${t.endedAt} >= ${t.startedAt} AND ${t.seconds} >= 0)`,
    ),
  ],
);

export const revisions = mysqlTable(
  "revisions",
  {
    ...baseColumns(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    requestedOn: day("requested_on").notNull(),
    description: varchar("description", { length: 1000 }).notNull(),
    /** Off for fixes of your own mistakes: they don't use up an included revision. */
    countsAgainstIncluded: boolean("counts_against_included").notNull().default(true),
    invoiceItemId: uuid("invoice_item_id").references(() => invoiceItems.id, {
      onDelete: "set null",
    }),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [index("revisions_project_idx").on(t.projectId, t.requestedOn)],
);

export const projectTemplates = mysqlTable(
  "project_templates",
  {
    ...baseColumns(),
    name: varchar("name", { length: 120 }).notNull(),
    serviceType: varchar("service_type", { length: 100 }),
    pricingType: mysqlEnum("pricing_type", pricingType.enumValues).notNull().default("fixed"),
    valueMinor: minor("value_minor"),
    currency: currency("currency").notNull().default("USD"),
    hourlyRateMinor: minor("hourly_rate_minor"),
    revisionsIncluded: int("revisions_included").notNull().default(0),
    extraRevisionPriceMinor: minor("extra_revision_price_minor"),
    description: text("description"),
    /** [{ title, priority, dueAfterDays }], validated by Zod (src/lib/validation/templates.ts). */
    tasks: json("tasks").notNull().default([]),
    /** Project checklist lines. */
    checklist: json("checklist").notNull().default([]),
  },
  (t) => [index("project_templates_owner_idx").on(t.ownerId)],
);

export const vaultEntries = mysqlTable(
  "vault_entries",
  {
    ...baseColumns(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    platform: varchar("platform", { length: 40 }).notNull(),
    /** Account / container / property ID. Not secret. */
    accountRef: varchar("account_ref", { length: 200 }),
    accessLevel: varchar("access_level", { length: 100 }),
    grantedOn: day("granted_on"),
    revokedOn: day("revoked_on"),
    /** AES-256-GCM, "v1.<nonce>.<ciphertext+tag>" in base64url (src/lib/vault-crypto.ts). */
    secretCipher: text("secret_cipher"),
    notesCipher: text("notes_cipher"),
    /** A short label for the secret, e.g. "API key" (not secret). */
    secretLabel: varchar("secret_label", { length: 100 }),
    isDemo: boolean("is_demo").notNull().default(false),
  },
  (t) => [index("vault_entries_client_idx").on(t.clientId)],
);

export const backups = mysqlTable(
  "backups",
  {
    ...baseColumns(),
    /** auto (daily) or manual. */
    kind: varchar("kind", { length: 16 }).notNull(),
    /** Where the file is kept. */
    path: varchar("path", { length: 500 }).notNull(),
    sizeBytes: int("size_bytes").notNull(),
    rowCounts: json("row_counts").$type<Record<string, number>>().notNull(),
  },
  (t) => [index("backups_owner_idx").on(t.ownerId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Automation (Phase 4)                                                */
/* ------------------------------------------------------------------ */

/** Personal API keys. Only a SHA-256 hash is stored; the key is shown once when created. */
export const apiKeys = mysqlTable(
  "api_keys",
  {
    ...baseColumns(),
    name: varchar("name", { length: 60 }).notNull(),
    /** The key's first characters ("pdk_AbCd1234"), to tell keys apart. Not secret. */
    prefix: varchar("prefix", { length: 16 }).notNull(),
    /** Hex SHA-256 of the whole key. */
    hash: char("hash", { length: 64 }).notNull(),
    /** "<resource>:<read|write>", e.g. "tasks:write". Write includes read. */
    scopes: json("scopes").$type<string[]>().notNull().default([]),
    expiresAt: ts("expires_at"),
    lastUsedAt: ts("last_used_at"),
    revokedAt: ts("revoked_at"),
  },
  (t) => [
    uniqueIndex("api_keys_hash_idx").on(t.hash),
    index("api_keys_owner_idx").on(t.ownerId, t.createdAt),
  ],
);

/** Where PixDesk sends events. The signing secret is encrypted like vault secrets. */
export const webhookEndpoints = mysqlTable(
  "webhook_endpoints",
  {
    ...baseColumns(),
    name: varchar("name", { length: 80 }).notNull(),
    url: varchar("url", { length: 500 }).notNull(),
    /** Event types, e.g. ["payment.received"]. */
    events: json("events").$type<string[]>().notNull().default([]),
    /** "v<version>.<nonce>.<ct>" with AAD "<endpoint id>:webhook_secret". */
    secretCipher: text("secret_cipher").notNull(),
    active: boolean("active").notNull().default(true),
    /** First failure since the last success; cleared on success. */
    failingSince: ts("failing_since"),
    lastSuccessAt: ts("last_success_at"),
  },
  (t) => [index("webhook_endpoints_owner_idx").on(t.ownerId)],
);

/**
 * Outbox: one row per event, written in the same transaction as the change (see logActivity).
 * The dispatcher freezes the object into `data` and makes one delivery per subscribed endpoint.
 */
export const webhookEvents = mysqlTable(
  "webhook_events",
  {
    ...baseColumns(),
    type: varchar("type", { length: 60 }).notNull(),
    entityType: varchar("entity_type", { length: 40 }).notNull(),
    entityId: uuid("entity_id").notNull(),
    previous: json("previous"),
    data: json("data"),
    /** For events that must fire once (task.overdue:<task>:<due>). */
    dedupeKey: varchar("dedupe_key", { length: 255 }),
    fannedOutAt: ts("fanned_out_at"),
    /** A dispatcher is working on it until then (if it dies, another picks it up after). */
    claimedUntil: ts("claimed_until"),
  },
  (t) => [
    index("webhook_events_pending_idx").on(t.fannedOutAt, t.createdAt),
    uniqueIndex("webhook_events_dedupe_unique").on(t.ownerId, t.dedupeKey),
  ],
);

export const webhookDeliveries = mysqlTable(
  "webhook_deliveries",
  {
    ...baseColumns(),
    endpointId: uuid("endpoint_id")
      .notNull()
      .references(() => webhookEndpoints.id, { onDelete: "cascade" }),
    /** Null for test pings. */
    eventId: uuid("event_id").references(() => webhookEvents.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 60 }).notNull(),
    /** pending, delivered or failed. */
    status: varchar("status", { length: 16 }).notNull().default("pending"),
    attempts: int("attempts").notNull().default(0),
    nextAttemptAt: ts("next_attempt_at").notNull().default(now),
    lastStatus: int("last_status"),
    lastError: varchar("last_error", { length: 500 }),
    deliveredAt: ts("delivered_at"),
  },
  (t) => [
    uniqueIndex("webhook_deliveries_endpoint_event_unique").on(t.endpointId, t.eventId),
    index("webhook_deliveries_due_idx").on(t.status, t.nextAttemptAt),
    index("webhook_deliveries_endpoint_idx").on(t.endpointId, t.createdAt),
    check("webhook_deliveries_status", sql`${t.status} in ('pending', 'delivered', 'failed')`),
  ],
);

/**
 * Secret links that need no sign-in: a lead inbox (website form, Calendly, n8n post new leads
 * to it) or the calendar feed. Only a hash of the token is stored; the link is shown once.
 */
export const inboundLinks = mysqlTable(
  "inbound_links",
  {
    ...baseColumns(),
    /** "lead" or "calendar". */
    purpose: varchar("purpose", { length: 16 }).notNull(),
    name: varchar("name", { length: 80 }).notNull(),
    /** First characters of the token, to tell links apart. Not secret. */
    prefix: varchar("prefix", { length: 16 }).notNull(),
    /** Hex SHA-256 of the token. */
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    /** Lead links: the lead source new clients get (unless the post names one). */
    leadSourceId: uuid("lead_source_id").references(() => leadSources.id, {
      onDelete: "set null",
    }),
    lastUsedAt: ts("last_used_at"),
  },
  (t) => [
    uniqueIndex("inbound_links_token_idx").on(t.tokenHash),
    index("inbound_links_owner_idx").on(t.ownerId, t.purpose),
    check("inbound_links_purpose", sql`${t.purpose} in ('lead', 'calendar')`),
  ],
);

/** Bell reminders already sent to Telegram (or held for quiet hours): each is sent once. */
export const telegramAlerts = mysqlTable(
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
  (t) => [uniqueIndex("telegram_alerts_notification_unique").on(t.notificationId)],
);

/** A Telegram action waiting for a button tap (e.g. /paid's Confirm). Expires after an hour. */
export const telegramPending = mysqlTable(
  "telegram_pending",
  {
    ...baseColumns(),
    kind: varchar("kind", { length: 20 }).notNull(),
    payload: json("payload").notNull(),
    expiresAt: ts("expires_at").notNull(),
    doneAt: ts("done_at"),
  },
  (t) => [index("telegram_pending_owner_idx").on(t.ownerId, t.createdAt)],
);

/** One CSV import: what it made, so it can be undone (Settings → Data → Import). */
export const importBatches = mysqlTable(
  "import_batches",
  {
    ...baseColumns(),
    /** clients, projects or payments. */
    kind: varchar("kind", { length: 16 }).notNull(),
    fileName: varchar("file_name", { length: 200 }).notNull(),
    imported: int("imported").notNull(),
    skipped: int("skipped").notNull(),
    undoneAt: ts("undone_at"),
  },
  (t) => [index("import_batches_owner_idx").on(t.ownerId, t.createdAt)],
);
