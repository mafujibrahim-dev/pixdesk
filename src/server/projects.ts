import "server-only";
import { and, asc, count, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import { changeSummary } from "@/lib/activity-summary";
import { fill, messages } from "@/lib/i18n";
import type { Currency } from "@/lib/money";
import { progressPercent, type ProgressCounts } from "@/lib/progress";
import { amountToMinor } from "@/lib/validation/common";
import type { projectInput } from "@/lib/validation/project";
import { comparable, jsonSafe } from "./clients";
import { todayKey } from "@/lib/time";
import { db, live, logActivity, schema as s, UserError } from "./core";
import { applyTemplate } from "./templates";

const p = s.projects;

export type ProjectRow = {
  id: string;
  title: string;
  clientId: string;
  clientName: string;
  statusId: string | null;
  statusName: string | null;
  statusColor: string | null;
  statusClosed: boolean;
  serviceType: string | null;
  pricingType: "fixed" | "hourly" | "retainer";
  valueMinor: string | null;
  hourlyRateMinor: string | null;
  currency: Currency;
  startDate: string | null;
  deadline: string | null;
  paymentDueDate: string | null;
  revisionsIncluded: number;
  extraRevisionPriceMinor: string | null;
  description: string | null;
  sourcePlatform: string | null;
  sortOrder: number;
  createdAt: Date;
  progress: number;
  counts: ProgressCounts;
  /** Finished time logged (set by pages that show it). */
  trackedSeconds?: number;
};

const columns = {
  id: p.id,
  title: p.title,
  clientId: p.clientId,
  clientName: s.clients.name,
  statusId: p.statusId,
  statusName: s.projectStatuses.name,
  statusColor: s.projectStatuses.color,
  statusClosed: s.projectStatuses.isClosed,
  serviceType: p.serviceType,
  pricingType: p.pricingType,
  valueMinor: p.valueMinor,
  hourlyRateMinor: p.hourlyRateMinor,
  currency: p.currency,
  startDate: p.startDate,
  deadline: p.deadline,
  paymentDueDate: p.paymentDueDate,
  revisionsIncluded: p.revisionsIncluded,
  extraRevisionPriceMinor: p.extraRevisionPriceMinor,
  description: p.description,
  sourcePlatform: p.sourcePlatform,
  sortOrder: p.sortOrder,
  createdAt: p.createdAt,
};

/** Done/total counts for tasks and checklist items (project's own and its tasks'). */
export async function progressFor(
  ownerId: string,
  projectIds: string[],
): Promise<Map<string, ProgressCounts>> {
  const out = new Map<string, ProgressCounts>(
    projectIds.map((id) => [id, { tasksDone: 0, tasksTotal: 0, itemsDone: 0, itemsTotal: 0 }]),
  );
  if (!projectIds.length) return out;
  const [tasks, items] = await Promise.all([
    db
      .select({
        projectId: s.tasks.projectId,
        total: count(),
        done: sql<number>`count(*) filter (where ${s.tasks.status} = 'done')::int`,
      })
      .from(s.tasks)
      .where(and(live(s.tasks, ownerId), inArray(s.tasks.projectId, projectIds)))
      .groupBy(s.tasks.projectId),
    db
      .select({
        projectId: sql<string>`coalesce(${s.checklistItems.projectId}, ${s.tasks.projectId})`,
        total: count(),
        done: sql<number>`count(*) filter (where ${s.checklistItems.done})::int`,
      })
      .from(s.checklistItems)
      .leftJoin(s.tasks, eq(s.tasks.id, s.checklistItems.taskId))
      .where(
        and(
          live(s.checklistItems, ownerId),
          or(
            inArray(s.checklistItems.projectId, projectIds),
            and(inArray(s.tasks.projectId, projectIds), sql`${s.tasks.deletedAt} is null`),
          ),
        ),
      )
      .groupBy(sql`coalesce(${s.checklistItems.projectId}, ${s.tasks.projectId})`),
  ]);
  for (const t of tasks) {
    const c = out.get(t.projectId!);
    if (c) Object.assign(c, { tasksDone: t.done, tasksTotal: t.total });
  }
  for (const i of items) {
    const c = out.get(i.projectId);
    if (c) Object.assign(c, { itemsDone: i.done, itemsTotal: i.total });
  }
  return out;
}

async function query(ownerId: string, where?: SQL) {
  const rows = await db
    .select(columns)
    .from(p)
    .innerJoin(s.clients, eq(s.clients.id, p.clientId))
    .leftJoin(s.projectStatuses, eq(s.projectStatuses.id, p.statusId))
    .where(and(live(p, ownerId), sql`${s.clients.deletedAt} is null`, where))
    .orderBy(asc(p.sortOrder), desc(p.createdAt));
  const counts = await progressFor(
    ownerId,
    rows.map((r) => r.id),
  );
  return rows.map((r): ProjectRow => {
    const c = counts.get(r.id)!;
    return {
      ...r,
      statusClosed: r.statusClosed ?? false,
      valueMinor: r.valueMinor === null ? null : String(r.valueMinor),
      hourlyRateMinor: r.hourlyRateMinor === null ? null : String(r.hourlyRateMinor),
      extraRevisionPriceMinor:
        r.extraRevisionPriceMinor === null ? null : String(r.extraRevisionPriceMinor),
      currency: r.currency as Currency,
      counts: c,
      progress: progressPercent(c),
    };
  });
}

export function listProjects(ownerId: string, opts: { clientId?: string } = {}) {
  return query(ownerId, opts.clientId ? eq(p.clientId, opts.clientId) : undefined);
}

export async function getProject(ownerId: string, id: string): Promise<ProjectRow | null> {
  return (await query(ownerId, eq(p.id, id)))[0] ?? null;
}

export async function statusOptions(ownerId: string) {
  return db
    .select({
      id: s.projectStatuses.id,
      name: s.projectStatuses.name,
      color: s.projectStatuses.color,
      isClosed: s.projectStatuses.isClosed,
    })
    .from(s.projectStatuses)
    .where(live(s.projectStatuses, ownerId))
    .orderBy(asc(s.projectStatuses.sortOrder));
}

async function statusName(ownerId: string, id: string | null) {
  if (!id) return messages.projects.noStatus;
  const [row] = await db
    .select({ name: s.projectStatuses.name })
    .from(s.projectStatuses)
    .where(and(live(s.projectStatuses, ownerId), eq(s.projectStatuses.id, id)));
  if (!row) throw new UserError(messages.errors.invalid);
  return row.name;
}

/** The row a project form input becomes (shared with CSV import). */
export function projectValues(v: z.output<typeof projectInput>) {
  return {
    clientId: v.clientId,
    title: v.title,
    serviceType: v.serviceType || null,
    pricingType: v.pricingType,
    valueMinor: amountToMinor(v.value, v.currency),
    hourlyRateMinor: v.pricingType === "hourly" ? amountToMinor(v.hourlyRate, v.currency) : null,
    currency: v.currency,
    statusId: v.statusId || null,
    startDate: v.startDate || null,
    deadline: v.deadline || null,
    paymentDueDate: v.paymentDueDate || null,
    revisionsIncluded: v.revisionsIncluded,
    extraRevisionPriceMinor: amountToMinor(v.extraRevisionPrice, v.currency),
    description: v.description || null,
    sourcePlatform: v.sourcePlatform || null,
  };
}

export async function saveProject(ownerId: string, v: z.output<typeof projectInput>) {
  const [client] = await db
    .select({ id: s.clients.id })
    .from(s.clients)
    .where(and(live(s.clients, ownerId), eq(s.clients.id, v.clientId)));
  if (!client) throw new UserError(messages.trash.notFound);
  const statusLabel = await statusName(ownerId, v.statusId || null);
  const values = projectValues(v);

  return db.transaction(async (tx) => {
    if (!v.id) {
      const [row] = await tx
        .insert(p)
        .values({ ownerId, ...values })
        .returning({ id: p.id });
      await logActivity(tx, ownerId, {
        entityType: "project",
        entityId: row!.id,
        action: "created",
        after: { clientId: v.clientId },
        summary: `${v.title}: ${messages.activity.created}`,
      });
      if (v.templateId) {
        await applyTemplate(tx, ownerId, v.templateId, row!.id, v.startDate || todayKey());
      }
      return row!.id;
    }
    const [before] = await tx
      .select()
      .from(p)
      .where(and(live(p, ownerId), eq(p.id, v.id)));
    if (!before) throw new UserError(messages.trash.notFound);
    await tx.update(p).set(values).where(eq(p.id, v.id));

    if (before.statusId !== values.statusId) {
      await logActivity(tx, ownerId, {
        entityType: "project",
        entityId: v.id,
        action: "status_changed",
        field: "status",
        before: before.statusId,
        after: values.statusId,
        summary: changeSummary(v.title, await statusName(ownerId, before.statusId), statusLabel),
      });
    }
    const fields = Object.keys(values).filter(
      (k) =>
        k !== "statusId" &&
        comparable(before[k as keyof typeof before]) !==
          comparable(values[k as keyof typeof values]),
    );
    if (fields.length) {
      const pick = (o: Record<string, unknown>) =>
        Object.fromEntries(fields.map((f) => [f, jsonSafe(o[f])]));
      await logActivity(tx, ownerId, {
        entityType: "project",
        entityId: v.id,
        action: "updated",
        field: fields.join(","),
        before: pick(before),
        after: pick(values),
        summary: `${v.title}: ${fill(messages.activity.updatedFields, {
          fields: fields
            .map((f) => (messages.projects.fields as Record<string, string>)[f] ?? f)
            .join(", "),
        })}`,
      });
    }
    return v.id;
  });
}

/** Board drag: new status and the column's order. */
export async function moveProject(
  ownerId: string,
  v: { id: string; statusId: string; orderedIds: string[] },
) {
  const label = await statusName(ownerId, v.statusId || null);
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(p)
      .where(and(live(p, ownerId), eq(p.id, v.id)));
    if (!before) throw new UserError(messages.trash.notFound);
    const statusId = v.statusId || null;
    if (before.statusId !== statusId) {
      await tx.update(p).set({ statusId }).where(eq(p.id, v.id));
      await logActivity(tx, ownerId, {
        entityType: "project",
        entityId: v.id,
        action: "status_changed",
        field: "status",
        before: before.statusId,
        after: statusId,
        summary: changeSummary(before.title, await statusName(ownerId, before.statusId), label),
      });
    }
    if (v.orderedIds.length) {
      await tx.execute(sql`
        update ${p} set sort_order = o.pos
        from unnest(ARRAY[${sql.join(
          v.orderedIds.map((id) => sql`${id}`),
          sql`,`,
        )}]::uuid[]) with ordinality as o(id, pos)
        where ${p.id} = o.id and ${p.ownerId} = ${ownerId} and ${p.deletedAt} is null`);
    }
  });
}

/** Project picker options: open projects first. */
export async function projectOptions(ownerId: string) {
  return db
    .select({ id: p.id, title: p.title, clientName: s.clients.name })
    .from(p)
    .innerJoin(s.clients, eq(s.clients.id, p.clientId))
    .leftJoin(s.projectStatuses, eq(s.projectStatuses.id, p.statusId))
    .where(and(live(p, ownerId), sql`${s.clients.deletedAt} is null`))
    .orderBy(sql`coalesce(${s.projectStatuses.isClosed}, false)`, asc(p.title));
}

/* Project updates (update / client feedback / revision request) */

export async function listUpdates(ownerId: string, projectId: string) {
  const u = s.projectUpdates;
  return db
    .select({ id: u.id, body: u.body, type: u.type, createdAt: u.createdAt })
    .from(u)
    .where(and(live(u, ownerId), eq(u.projectId, projectId)))
    .orderBy(desc(u.createdAt));
}

export async function addUpdate(
  ownerId: string,
  v: { projectId: string; body: string; type: "update" | "client_feedback" | "revision_request" },
) {
  const project = await getProject(ownerId, v.projectId);
  if (!project) throw new UserError(messages.trash.notFound);
  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(s.projectUpdates)
      .values({ ownerId, ...v })
      .returning({ id: s.projectUpdates.id });
    await logActivity(tx, ownerId, {
      entityType: "update",
      entityId: row!.id,
      action: "created",
      after: { projectId: v.projectId, type: v.type },
      summary: `${project.title}: ${messages.projects.updateTypes[v.type]} — ${v.body.slice(0, 60)}`,
    });
  });
}
