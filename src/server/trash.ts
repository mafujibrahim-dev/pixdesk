import "server-only";
import { type SQL, and, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { Column } from "drizzle-orm";
import { fill, messages } from "@/lib/i18n";
import { highestSeq } from "@/lib/invoice";
import { activityLabel } from "@/lib/activity-summary";
import { formatMoney, type Currency } from "@/lib/money";
import { formatDuration } from "@/lib/timekeeping";
import {
  db,
  logActivity,
  owned,
  schema as s,
  UserError,
  type EntityType,
  type Tx,
  sqlTime,
} from "./core";
import { refreshForPayments } from "./money-status";

/** "1h 30m · Website audit" */
function timeLabel(seconds: number | null, projectTitle: string | null) {
  return `${formatDuration(seconds ?? 0)} · ${projectTitle ?? messages.time.personal}`;
}

/** A running timer that goes to Trash is stopped first, so restoring it can't clash with another. */
async function stopTimers(tx: Tx, ownerId: string, where: ReturnType<typeof and>, at: Date) {
  await tx
    .update(s.timeEntries)
    .set({
      endedAt: at,
      seconds: sql<number>`greatest(0, timestampdiff(second, ${s.timeEntries.startedAt}, ${sqlTime(at)}))`,
    })
    .where(and(owned(s.timeEntries, ownerId), isNull(s.timeEntries.endedAt), where));
}

/** "$1,000.00 · Olivia Bennett" */
function paymentLabel(gross: bigint, currency: string, clientName: string) {
  return `${formatMoney(gross, currency as Currency)} · ${clientName}`;
}

/** Deleting or restoring a payment changes what its invoice and project count as paid. */
async function afterChange(tx: Tx, ownerId: string, type: EntityType, id: string) {
  if (type !== "payment") return;
  const [p] = await tx
    .select({ invoiceId: s.payments.invoiceId, projectId: s.payments.projectId })
    .from(s.payments)
    .where(and(owned(s.payments, ownerId), eq(s.payments.id, id)));
  if (p) await refreshForPayments(tx, ownerId, [p]);
}

/**
 * Soft delete with cascade. Deleting a parent stamps the same `deleted_at` on its live children,
 * so restoring the parent brings back exactly what went with it (children trashed earlier stay).
 */

const TABLES = {
  client: s.clients,
  project: s.projects,
  task: s.tasks,
  note: s.clientNotes,
  link: s.attachments,
  update: s.projectUpdates,
  checklist: s.checklistItems,
  payment: s.payments,
  invoice: s.invoices,
  expense: s.expenses,
  retainer: s.retainers,
  time: s.timeEntries,
  revision: s.revisions,
  template: s.projectTemplates,
  vault: s.vaultEntries,
} as const;

export const TRASH_DAYS = 30;

const vaultLabel = (platform: string) =>
  messages.vault.platforms[platform as keyof typeof messages.vault.platforms] ?? platform;

type Row = { id: string; deletedAt: Date | null; label: string; parent: ParentRef | null };
type ParentRef = { type: EntityType; id: string };

async function loadRow(tx: Tx, ownerId: string, type: EntityType, id: string): Promise<Row | null> {
  switch (type) {
    case "payment": {
      const [r] = await tx
        .select({
          id: s.payments.id,
          deletedAt: s.payments.deletedAt,
          gross: s.payments.grossMinor,
          currency: s.payments.currency,
          clientId: s.payments.clientId,
          clientName: s.clients.name,
        })
        .from(s.payments)
        .innerJoin(s.clients, eq(s.clients.id, s.payments.clientId))
        .where(and(owned(s.payments, ownerId), eq(s.payments.id, id)));
      return r
        ? {
            id: r.id,
            deletedAt: r.deletedAt,
            label: paymentLabel(r.gross, r.currency, r.clientName),
            parent: { type: "client", id: r.clientId },
          }
        : null;
    }
    case "invoice": {
      const [r] = await tx
        .select({
          id: s.invoices.id,
          deletedAt: s.invoices.deletedAt,
          label: s.invoices.number,
          clientId: s.invoices.clientId,
        })
        .from(s.invoices)
        .where(and(owned(s.invoices, ownerId), eq(s.invoices.id, id)));
      return r ? { ...r, parent: { type: "client", id: r.clientId } } : null;
    }
    case "expense": {
      const [r] = await tx
        .select({
          id: s.expenses.id,
          deletedAt: s.expenses.deletedAt,
          label: s.expenses.description,
          clientId: s.expenses.clientId,
        })
        .from(s.expenses)
        .where(and(owned(s.expenses, ownerId), eq(s.expenses.id, id)));
      return r ? { ...r, parent: r.clientId ? { type: "client", id: r.clientId } : null } : null;
    }
    case "retainer": {
      const [r] = await tx
        .select({
          id: s.retainers.id,
          deletedAt: s.retainers.deletedAt,
          label: s.retainers.description,
          clientId: s.retainers.clientId,
        })
        .from(s.retainers)
        .where(and(owned(s.retainers, ownerId), eq(s.retainers.id, id)));
      return r ? { ...r, parent: { type: "client", id: r.clientId } } : null;
    }
    case "template": {
      const [r] = await tx
        .select({
          id: s.projectTemplates.id,
          deletedAt: s.projectTemplates.deletedAt,
          label: s.projectTemplates.name,
        })
        .from(s.projectTemplates)
        .where(and(owned(s.projectTemplates, ownerId), eq(s.projectTemplates.id, id)));
      return r ? { ...r, parent: null } : null;
    }
    case "vault": {
      const [r] = await tx
        .select({
          id: s.vaultEntries.id,
          deletedAt: s.vaultEntries.deletedAt,
          label: s.vaultEntries.platform,
          clientId: s.vaultEntries.clientId,
        })
        .from(s.vaultEntries)
        .where(and(owned(s.vaultEntries, ownerId), eq(s.vaultEntries.id, id)));
      return r
        ? { ...r, label: vaultLabel(r.label), parent: { type: "client", id: r.clientId } }
        : null;
    }
    case "revision": {
      const [r] = await tx
        .select({
          id: s.revisions.id,
          deletedAt: s.revisions.deletedAt,
          label: s.revisions.description,
          projectId: s.revisions.projectId,
        })
        .from(s.revisions)
        .where(and(owned(s.revisions, ownerId), eq(s.revisions.id, id)));
      return r ? { ...r, parent: { type: "project", id: r.projectId } } : null;
    }
    case "time": {
      const [r] = await tx
        .select({
          id: s.timeEntries.id,
          deletedAt: s.timeEntries.deletedAt,
          seconds: s.timeEntries.seconds,
          projectId: s.timeEntries.projectId,
          title: s.projects.title,
        })
        .from(s.timeEntries)
        .leftJoin(s.projects, eq(s.projects.id, s.timeEntries.projectId))
        .where(and(owned(s.timeEntries, ownerId), eq(s.timeEntries.id, id)));
      return r
        ? {
            id: r.id,
            deletedAt: r.deletedAt,
            label: timeLabel(r.seconds, r.title),
            parent: r.projectId ? { type: "project", id: r.projectId } : null,
          }
        : null;
    }
    case "client": {
      const [r] = await tx
        .select({ id: s.clients.id, deletedAt: s.clients.deletedAt, label: s.clients.name })
        .from(s.clients)
        .where(and(owned(s.clients, ownerId), eq(s.clients.id, id)));
      return r ? { ...r, parent: null } : null;
    }
    case "project": {
      const [r] = await tx
        .select({
          id: s.projects.id,
          deletedAt: s.projects.deletedAt,
          label: s.projects.title,
          clientId: s.projects.clientId,
        })
        .from(s.projects)
        .where(and(owned(s.projects, ownerId), eq(s.projects.id, id)));
      return r ? { ...r, parent: { type: "client", id: r.clientId } } : null;
    }
    case "task": {
      const [r] = await tx
        .select({
          id: s.tasks.id,
          deletedAt: s.tasks.deletedAt,
          label: s.tasks.title,
          projectId: s.tasks.projectId,
        })
        .from(s.tasks)
        .where(and(owned(s.tasks, ownerId), eq(s.tasks.id, id)));
      return r ? { ...r, parent: r.projectId ? { type: "project", id: r.projectId } : null } : null;
    }
    case "note": {
      const [r] = await tx
        .select({
          id: s.clientNotes.id,
          deletedAt: s.clientNotes.deletedAt,
          label: s.clientNotes.body,
          clientId: s.clientNotes.clientId,
        })
        .from(s.clientNotes)
        .where(and(owned(s.clientNotes, ownerId), eq(s.clientNotes.id, id)));
      return r ? { ...r, parent: { type: "client", id: r.clientId } } : null;
    }
    case "link": {
      const [r] = await tx
        .select({
          id: s.attachments.id,
          deletedAt: s.attachments.deletedAt,
          label: s.attachments.label,
          clientId: s.attachments.clientId,
          projectId: s.attachments.projectId,
        })
        .from(s.attachments)
        .where(and(owned(s.attachments, ownerId), eq(s.attachments.id, id)));
      if (!r) return null;
      const parent: ParentRef = r.projectId
        ? { type: "project", id: r.projectId }
        : { type: "client", id: r.clientId! };
      return { ...r, parent };
    }
    case "update": {
      const [r] = await tx
        .select({
          id: s.projectUpdates.id,
          deletedAt: s.projectUpdates.deletedAt,
          label: s.projectUpdates.body,
          projectId: s.projectUpdates.projectId,
        })
        .from(s.projectUpdates)
        .where(and(owned(s.projectUpdates, ownerId), eq(s.projectUpdates.id, id)));
      return r ? { ...r, parent: { type: "project", id: r.projectId } } : null;
    }
    case "checklist": {
      const [r] = await tx
        .select({
          id: s.checklistItems.id,
          deletedAt: s.checklistItems.deletedAt,
          label: s.checklistItems.text,
          projectId: s.checklistItems.projectId,
          taskId: s.checklistItems.taskId,
        })
        .from(s.checklistItems)
        .where(and(owned(s.checklistItems, ownerId), eq(s.checklistItems.id, id)));
      if (!r) return null;
      const parent: ParentRef = r.taskId
        ? { type: "task", id: r.taskId }
        : { type: "project", id: r.projectId! };
      return { ...r, parent };
    }
  }
}

/** Sets deleted_at on children of `type/id`. `match` selects which children: live ones, or ones stamped `at`. */
async function cascade(
  tx: Tx,
  ownerId: string,
  type: EntityType,
  id: string,
  match: "live" | Date,
  value: Date | null,
) {
  const sel = (col: Column) => (match === "live" ? isNull(col) : eq(col, match));

  let projectIds: string[] = [];
  let taskIds: string[] = [];

  if (type === "client") {
    projectIds = await moveRows(
      tx,
      s.projects,
      and(owned(s.projects, ownerId), eq(s.projects.clientId, id), sel(s.projects.deletedAt))!,
      value,
    );
    await tx
      .update(s.clientNotes)
      .set({ deletedAt: value })
      .where(
        and(
          owned(s.clientNotes, ownerId),
          eq(s.clientNotes.clientId, id),
          sel(s.clientNotes.deletedAt),
        ),
      );
    await tx
      .update(s.attachments)
      .set({ deletedAt: value })
      .where(
        and(
          owned(s.attachments, ownerId),
          eq(s.attachments.clientId, id),
          sel(s.attachments.deletedAt),
        ),
      );
  }
  if (type === "client") {
    // Money that belongs to the client goes to Trash with it (and comes back with it).
    for (const table of [s.payments, s.invoices, s.expenses, s.retainers, s.vaultEntries]) {
      await tx
        .update(table)
        .set({ deletedAt: value })
        .where(and(owned(table, ownerId), eq(table.clientId, id), sel(table.deletedAt)));
    }
  }
  if (type === "project") projectIds = [id];

  if (projectIds.length) {
    await tx
      .update(s.revisions)
      .set({ deletedAt: value })
      .where(
        and(
          owned(s.revisions, ownerId),
          inArray(s.revisions.projectId, projectIds),
          sel(s.revisions.deletedAt),
        ),
      );
    if (value) await stopTimers(tx, ownerId, inArray(s.timeEntries.projectId, projectIds), value);
    await tx
      .update(s.timeEntries)
      .set({ deletedAt: value })
      .where(
        and(
          owned(s.timeEntries, ownerId),
          inArray(s.timeEntries.projectId, projectIds),
          sel(s.timeEntries.deletedAt),
        ),
      );
    taskIds = await moveRows(
      tx,
      s.tasks,
      and(owned(s.tasks, ownerId), inArray(s.tasks.projectId, projectIds), sel(s.tasks.deletedAt))!,
      value,
    );
    await tx
      .update(s.projectUpdates)
      .set({ deletedAt: value })
      .where(
        and(
          owned(s.projectUpdates, ownerId),
          inArray(s.projectUpdates.projectId, projectIds),
          sel(s.projectUpdates.deletedAt),
        ),
      );
    await tx
      .update(s.attachments)
      .set({ deletedAt: value })
      .where(
        and(
          owned(s.attachments, ownerId),
          inArray(s.attachments.projectId, projectIds),
          sel(s.attachments.deletedAt),
        ),
      );
  }
  if (type === "task") taskIds = [id];

  const checklistParents = [
    ...(projectIds.length ? [inArray(s.checklistItems.projectId, projectIds)] : []),
    ...(taskIds.length ? [inArray(s.checklistItems.taskId, taskIds)] : []),
  ];
  if (checklistParents.length) {
    await tx
      .update(s.checklistItems)
      .set({ deletedAt: value })
      .where(
        and(
          owned(s.checklistItems, ownerId),
          or(...checklistParents),
          sel(s.checklistItems.deletedAt),
        ),
      );
  }
}

/** Sets deleted_at on the rows `where` picks (locked first) and returns their ids. */
async function moveRows(
  tx: Tx,
  table: typeof s.projects | typeof s.tasks,
  where: SQL,
  value: Date | null,
): Promise<string[]> {
  const rows = await tx.select({ id: table.id }).from(table).where(where).for("update");
  const ids = rows.map((r) => r.id);
  if (ids.length) await tx.update(table).set({ deletedAt: value }).where(inArray(table.id, ids));
  return ids;
}

export async function softDelete(ownerId: string, type: EntityType, id: string) {
  return db.transaction(async (tx) => {
    const row = await loadRow(tx, ownerId, type, id);
    if (!row || row.deletedAt) throw new UserError(messages.trash.notFound);
    const now = new Date();
    const table = TABLES[type];
    if (type === "time") await stopTimers(tx, ownerId, eq(s.timeEntries.id, id), now);
    await tx.update(table).set({ deletedAt: now }).where(eq(table.id, id));
    await cascade(tx, ownerId, type, id, "live", now);
    await afterChange(tx, ownerId, type, id);
    await logActivity(tx, ownerId, {
      entityType: type,
      entityId: id,
      action: "deleted",
      summary: `${activityLabel(type, row.label)}: ${messages.activity.deleted}`,
    });
    return { label: row.label };
  });
}

export async function restore(ownerId: string, type: EntityType, id: string) {
  return db.transaction(async (tx) => {
    const row = await loadRow(tx, ownerId, type, id);
    if (!row?.deletedAt) throw new UserError(messages.trash.notFound);
    if (row.parent) {
      const parent = await loadRow(tx, ownerId, row.parent.type, row.parent.id);
      if (parent?.deletedAt) {
        throw new UserError(fill(messages.trash.parentInTrash, { parent: parent.label }));
      }
    }
    const table = TABLES[type];
    await tx.update(table).set({ deletedAt: null }).where(eq(table.id, id));
    await cascade(tx, ownerId, type, id, row.deletedAt, null);
    await afterChange(tx, ownerId, type, id);
    await logActivity(tx, ownerId, {
      entityType: type,
      entityId: id,
      action: "restored",
      summary: `${activityLabel(type, row.label)}: ${messages.activity.restored}`,
    });
    return { label: row.label };
  });
}

/** Deletes for good. Foreign keys cascade to children (tasks → checklists, projects → tasks…). */
async function hardDelete(tx: Tx, ownerId: string, type: EntityType, ids: string[]) {
  if (!ids.length) return;
  if (type === "client") {
    // projects.client_id is ON DELETE RESTRICT, so remove the client's projects first.
    await tx
      .delete(s.projects)
      .where(and(owned(s.projects, ownerId), inArray(s.projects.clientId, ids)));
  }
  // Years whose invoices are going for good, to give back their trailing numbers after.
  const years =
    type === "invoice" || type === "client"
      ? await tx
          .selectDistinct({ year: sql<number>`year(${s.invoices.issueDate})`.mapWith(Number) })
          .from(s.invoices)
          .where(
            and(
              owned(s.invoices, ownerId),
              inArray(type === "invoice" ? s.invoices.id : s.invoices.clientId, ids),
            ),
          )
      : [];
  const table = TABLES[type];
  await tx.delete(table).where(and(owned(table, ownerId), inArray(table.id, ids)));
  for (const { year } of years) await releaseInvoiceNumbers(tx, ownerId, year);
  // Reminders point at entities loosely (no foreign key), so remove them here.
  await tx
    .delete(s.notifications)
    .where(
      and(
        owned(s.notifications, ownerId),
        eq(s.notifications.entityType, type),
        inArray(s.notifications.entityId, ids),
      ),
    );
}

/**
 * After invoices are deleted for good, the year's counter falls back to the highest number still
 * in use (Trash included), so deleting the newest invoice frees its number. It never goes up, and
 * numbers in the middle are never reused.
 */
async function releaseInvoiceNumbers(tx: Tx, ownerId: string, year: number) {
  const [settings] = await tx
    .select({ prefix: s.settings.invoicePrefix })
    .from(s.settings)
    .where(eq(s.settings.ownerId, ownerId));
  const prefix = settings?.prefix ?? "PIX";
  const left = await tx
    .select({ number: s.invoices.number })
    .from(s.invoices)
    .where(
      and(owned(s.invoices, ownerId), sql`${s.invoices.number} like ${`${prefix}-${year}-%`}`),
    );
  const highest = highestSeq(
    left.map((r) => r.number),
    prefix,
    year,
  );
  await tx
    .update(s.invoiceCounters)
    .set({ last: highest })
    .where(
      and(
        owned(s.invoiceCounters, ownerId),
        eq(s.invoiceCounters.year, year),
        sql`${s.invoiceCounters.last} > ${highest}`,
      ),
    );
}

export async function purge(ownerId: string, type: EntityType, id: string) {
  return db.transaction(async (tx) => {
    const row = await loadRow(tx, ownerId, type, id);
    if (!row?.deletedAt) throw new UserError(messages.trash.notFound);
    await hardDelete(tx, ownerId, type, [id]);
    await logActivity(tx, ownerId, {
      entityType: type,
      entityId: id,
      action: "purged",
      summary: `${activityLabel(type, row.label)}: ${messages.activity.purged}`,
    });
  });
}

/** Removes everything that has been in Trash longer than TRASH_DAYS. */
export async function purgeExpired(ownerId: string, now = new Date()) {
  const cutoff = new Date(now.getTime() - TRASH_DAYS * 86_400_000);
  await db.transaction(async (tx) => {
    // Children before parents; FK cascades handle anything attached.
    for (const type of [
      "checklist",
      "update",
      "link",
      "note",
      "task",
      "time",
      "revision",
      "template",
      "vault",
      "payment",
      "expense",
      "invoice",
      "retainer",
      "project",
      "client",
    ] as const) {
      const table = TABLES[type];
      const rows = await tx
        .select({ id: table.id })
        .from(table)
        .where(and(owned(table, ownerId), isNotNull(table.deletedAt), lt(table.deletedAt, cutoff)));
      await hardDelete(
        tx,
        ownerId,
        type,
        rows.map((r) => r.id),
      );
    }
  });
}

export type TrashItem = {
  type: EntityType;
  id: string;
  label: string;
  deletedAt: Date;
  /** Children that went to Trash with it, by type. */
  includes: Partial<Record<EntityType, number>>;
};

/** Top-level Trash entries; children deleted together with a parent are counted under it. */
export async function listTrash(ownerId: string): Promise<TrashItem[]> {
  const [
    clients,
    projects,
    tasks,
    notes,
    links,
    updates,
    checklists,
    payments,
    invoices,
    expenses,
    retainers,
    times,
    revisions,
    templates,
    vaults,
  ] = await Promise.all([
    db
      .select({ id: s.clients.id, label: s.clients.name, deletedAt: s.clients.deletedAt })
      .from(s.clients)
      .where(and(owned(s.clients, ownerId), isNotNull(s.clients.deletedAt))),
    db
      .select({
        id: s.projects.id,
        label: s.projects.title,
        deletedAt: s.projects.deletedAt,
        p1: s.projects.clientId,
      })
      .from(s.projects)
      .where(and(owned(s.projects, ownerId), isNotNull(s.projects.deletedAt))),
    db
      .select({
        id: s.tasks.id,
        label: s.tasks.title,
        deletedAt: s.tasks.deletedAt,
        p1: s.tasks.projectId,
      })
      .from(s.tasks)
      .where(and(owned(s.tasks, ownerId), isNotNull(s.tasks.deletedAt))),
    db
      .select({
        id: s.clientNotes.id,
        label: s.clientNotes.body,
        deletedAt: s.clientNotes.deletedAt,
        p1: s.clientNotes.clientId,
      })
      .from(s.clientNotes)
      .where(and(owned(s.clientNotes, ownerId), isNotNull(s.clientNotes.deletedAt))),
    db
      .select({
        id: s.attachments.id,
        label: s.attachments.label,
        deletedAt: s.attachments.deletedAt,
        p1: s.attachments.clientId,
        p2: s.attachments.projectId,
      })
      .from(s.attachments)
      .where(and(owned(s.attachments, ownerId), isNotNull(s.attachments.deletedAt))),
    db
      .select({
        id: s.projectUpdates.id,
        label: s.projectUpdates.body,
        deletedAt: s.projectUpdates.deletedAt,
        p1: s.projectUpdates.projectId,
      })
      .from(s.projectUpdates)
      .where(and(owned(s.projectUpdates, ownerId), isNotNull(s.projectUpdates.deletedAt))),
    db
      .select({
        id: s.checklistItems.id,
        label: s.checklistItems.text,
        deletedAt: s.checklistItems.deletedAt,
        p1: s.checklistItems.projectId,
        p2: s.checklistItems.taskId,
      })
      .from(s.checklistItems)
      .where(and(owned(s.checklistItems, ownerId), isNotNull(s.checklistItems.deletedAt))),
    db
      .select({
        id: s.payments.id,
        gross: s.payments.grossMinor,
        currency: s.payments.currency,
        clientName: s.clients.name,
        deletedAt: s.payments.deletedAt,
        p1: s.payments.clientId,
      })
      .from(s.payments)
      .innerJoin(s.clients, eq(s.clients.id, s.payments.clientId))
      .where(and(owned(s.payments, ownerId), isNotNull(s.payments.deletedAt)))
      .then((rows) =>
        rows.map((r) => ({ ...r, label: paymentLabel(r.gross, r.currency, r.clientName) })),
      ),
    db
      .select({
        id: s.invoices.id,
        label: s.invoices.number,
        deletedAt: s.invoices.deletedAt,
        p1: s.invoices.clientId,
      })
      .from(s.invoices)
      .where(and(owned(s.invoices, ownerId), isNotNull(s.invoices.deletedAt))),
    db
      .select({
        id: s.expenses.id,
        label: s.expenses.description,
        deletedAt: s.expenses.deletedAt,
        p1: s.expenses.clientId,
      })
      .from(s.expenses)
      .where(and(owned(s.expenses, ownerId), isNotNull(s.expenses.deletedAt))),
    db
      .select({
        id: s.retainers.id,
        label: s.retainers.description,
        deletedAt: s.retainers.deletedAt,
        p1: s.retainers.clientId,
      })
      .from(s.retainers)
      .where(and(owned(s.retainers, ownerId), isNotNull(s.retainers.deletedAt))),
    db
      .select({
        id: s.timeEntries.id,
        seconds: s.timeEntries.seconds,
        title: s.projects.title,
        deletedAt: s.timeEntries.deletedAt,
        p1: s.timeEntries.projectId,
      })
      .from(s.timeEntries)
      .leftJoin(s.projects, eq(s.projects.id, s.timeEntries.projectId))
      .where(and(owned(s.timeEntries, ownerId), isNotNull(s.timeEntries.deletedAt)))
      .then((rows) => rows.map((r) => ({ ...r, label: timeLabel(r.seconds, r.title) }))),
    db
      .select({
        id: s.revisions.id,
        label: s.revisions.description,
        deletedAt: s.revisions.deletedAt,
        p1: s.revisions.projectId,
      })
      .from(s.revisions)
      .where(and(owned(s.revisions, ownerId), isNotNull(s.revisions.deletedAt))),
    db
      .select({
        id: s.projectTemplates.id,
        label: s.projectTemplates.name,
        deletedAt: s.projectTemplates.deletedAt,
      })
      .from(s.projectTemplates)
      .where(and(owned(s.projectTemplates, ownerId), isNotNull(s.projectTemplates.deletedAt))),
    db
      .select({
        id: s.vaultEntries.id,
        label: s.vaultEntries.platform,
        deletedAt: s.vaultEntries.deletedAt,
        p1: s.vaultEntries.clientId,
      })
      .from(s.vaultEntries)
      .where(and(owned(s.vaultEntries, ownerId), isNotNull(s.vaultEntries.deletedAt)))
      .then((rows) => rows.map((r) => ({ ...r, label: vaultLabel(r.label) }))),
  ]);

  type R = {
    id: string;
    label: string;
    deletedAt: Date | null;
    p1?: string | null;
    p2?: string | null;
  };
  const byType: Record<EntityType, R[]> = {
    client: clients,
    project: projects,
    task: tasks,
    note: notes,
    link: links,
    update: updates,
    checklist: checklists,
    payment: payments,
    invoice: invoices,
    expense: expenses,
    retainer: retainers,
    time: times,
    revision: revisions,
    template: templates,
    vault: vaults,
  };
  // Where each child's parent lives, in the same order as the p1/p2 columns above.
  const parentTypes: Record<EntityType, [EntityType?, EntityType?]> = {
    client: [],
    project: ["client"],
    task: ["project"],
    note: ["client"],
    link: ["client", "project"],
    update: ["project"],
    checklist: ["project", "task"],
    payment: ["client"],
    invoice: ["client"],
    expense: ["client"],
    retainer: ["client"],
    time: ["project"],
    revision: ["project"],
    template: [],
    vault: ["client"],
  };
  const stamp = new Map<string, number>();
  for (const rows of Object.values(byType)) {
    for (const r of rows) stamp.set(r.id, r.deletedAt!.getTime());
  }

  const items = new Map<string, TrashItem>();
  const topOf = new Map<string, string>(); // child id -> top-level item id

  // Parents come first in this order, so a child's top-level parent is already known.
  for (const type of [
    "client",
    "project",
    "task",
    "note",
    "link",
    "update",
    "checklist",
    "payment",
    "invoice",
    "expense",
    "retainer",
    "time",
    "revision",
    "template",
    "vault",
  ] as const) {
    for (const r of byType[type]) {
      const [t1, t2] = parentTypes[type];
      const parentId = (r.p2 && t2 ? r.p2 : null) ?? (r.p1 && t1 ? r.p1 : null);
      const sameBatch = parentId !== null && stamp.get(parentId) === r.deletedAt!.getTime();
      if (sameBatch) {
        const top = topOf.get(parentId) ?? parentId;
        topOf.set(r.id, top);
        const item = items.get(top);
        if (item) item.includes[type] = (item.includes[type] ?? 0) + 1;
        continue;
      }
      items.set(r.id, { type, id: r.id, label: r.label, deletedAt: r.deletedAt!, includes: {} });
    }
  }
  return [...items.values()].sort((a, b) => b.deletedAt.getTime() - a.deletedAt.getTime());
}
