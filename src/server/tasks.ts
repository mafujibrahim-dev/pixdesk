import "server-only";
import { TZDate } from "@date-fns/tz";
import { and, asc, count, eq, gte, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import { activityLabel, changeSummary } from "@/lib/activity-summary";
import { fromLocalInput } from "@/lib/format";
import { messages } from "@/lib/i18n";
import { formatRule, nextOccurrence, parseRule } from "@/lib/recurrence";
import { APP_TZ, localDayBounds, todayKey } from "@/lib/time";
import type { quickTaskInput, taskInput } from "@/lib/validation/project";
import { db, live, logActivity, schema as s, UserError, type Tx } from "./core";

const t = s.tasks;
type Priority = (typeof s.taskPriority.enumValues)[number];
type Status = (typeof s.taskStatus.enumValues)[number];

export type TaskRow = {
  id: string;
  title: string;
  priority: Priority;
  status: Status;
  dueAt: Date | null;
  projectId: string | null;
  projectTitle: string | null;
  clientId: string | null;
  clientName: string | null;
  myDayOn: string | null;
  isRecurring: boolean;
  recurrenceRule: string | null;
  completedAt: Date | null;
  sortOrder: number;
  checklistDone: number;
  checklistTotal: number;
};

const columns = {
  id: t.id,
  title: t.title,
  priority: t.priority,
  status: t.status,
  dueAt: t.dueAt,
  projectId: t.projectId,
  projectTitle: s.projects.title,
  clientId: s.projects.clientId,
  clientName: s.clients.name,
  myDayOn: t.myDayOn,
  isRecurring: t.isRecurring,
  recurrenceRule: t.recurrenceRule,
  completedAt: t.completedAt,
  sortOrder: t.sortOrder,
};

export async function listTasks(ownerId: string, where?: SQL): Promise<TaskRow[]> {
  const rows = await db
    .select(columns)
    .from(t)
    .leftJoin(s.projects, eq(s.projects.id, t.projectId))
    .leftJoin(s.clients, eq(s.clients.id, s.projects.clientId))
    .where(
      and(
        live(t, ownerId),
        // A task in a trashed project is hidden even if it wasn't trashed itself.
        sql`(${t.projectId} is null or ${s.projects.deletedAt} is null)`,
        where,
      ),
    )
    .orderBy(asc(t.sortOrder), asc(t.dueAt), asc(t.createdAt));
  const ids = rows.map((r) => r.id);
  const counts = ids.length
    ? await db
        .select({
          taskId: s.checklistItems.taskId,
          total: count(),
          done: sql<number>`count(*) filter (where ${s.checklistItems.done})::int`,
        })
        .from(s.checklistItems)
        .where(and(live(s.checklistItems, ownerId), inArray(s.checklistItems.taskId, ids)))
        .groupBy(s.checklistItems.taskId)
    : [];
  const byTask = new Map(counts.map((c) => [c.taskId, c]));
  return rows.map((r) => ({
    ...r,
    checklistDone: byTask.get(r.id)?.done ?? 0,
    checklistTotal: byTask.get(r.id)?.total ?? 0,
  }));
}

export const tasksForProject = (ownerId: string, projectId: string) =>
  listTasks(ownerId, eq(t.projectId, projectId));

export const personalTasks = (ownerId: string) => listTasks(ownerId, isNull(t.projectId));

/** Open tasks due before the end of today, pinned to today, or completed today (Dhaka). */
export async function myDayTasks(ownerId: string, now = new Date()) {
  const { start, end } = localDayBounds(now);
  return listTasks(
    ownerId,
    or(
      and(ne(t.status, "done"), lt(t.dueAt, end)),
      and(ne(t.status, "done"), eq(t.myDayOn, todayKey(now))),
      and(eq(t.status, "done"), gte(t.completedAt, start)),
    ),
  );
}

/** Open tasks due in the next `days` days after today. */
export async function upcomingTasks(ownerId: string, days = 7, now = new Date()) {
  const { end } = localDayBounds(now);
  const until = new Date(end.getTime() + days * 86_400_000);
  return listTasks(ownerId, and(ne(t.status, "done"), gte(t.dueAt, end), lt(t.dueAt, until)));
}

/** Builds an RRULE from the repeat choice and the due date (in Dhaka). */
export function ruleFor(repeat: "none" | "daily" | "weekly" | "monthly", due: Date | null) {
  if (repeat === "none") return null;
  if (!due) throw new UserError(messages.tasks.repeatNeedsDue);
  const local = new TZDate(due, APP_TZ);
  if (repeat === "daily")
    return formatRule({ freq: "DAILY", interval: 1, byDay: [], byMonthDay: null });
  if (repeat === "weekly")
    return formatRule({ freq: "WEEKLY", interval: 1, byDay: [local.getDay()], byMonthDay: null });
  return formatRule({ freq: "MONTHLY", interval: 1, byDay: [], byMonthDay: local.getDate() });
}

export function repeatOf(rule: string | null): "none" | "daily" | "weekly" | "monthly" {
  const r = parseRule(rule);
  return r ? (r.freq.toLowerCase() as "daily" | "weekly" | "monthly") : "none";
}

async function assertProject(ownerId: string, projectId: string | null) {
  if (!projectId) return;
  const [row] = await db
    .select({ id: s.projects.id })
    .from(s.projects)
    .where(and(live(s.projects, ownerId), eq(s.projects.id, projectId)));
  if (!row) throw new UserError(messages.trash.notFound);
}

export async function saveTask(ownerId: string, v: z.output<typeof taskInput>) {
  const projectId = v.projectId || null;
  await assertProject(ownerId, projectId);
  const dueAt = v.dueAt ? fromLocalInput(v.dueAt) : null;
  const rule = ruleFor(v.repeat, dueAt);
  const values = {
    title: v.title,
    projectId,
    priority: v.priority,
    dueAt,
    isRecurring: rule !== null,
    recurrenceRule: rule,
    myDayOn: v.pinToday ? todayKey() : null,
  };

  return db.transaction(async (tx) => {
    if (!v.id) {
      const [row] = await tx
        .insert(t)
        .values({
          ownerId,
          ...values,
          status: v.status,
          sortOrder: await nextSort(tx, ownerId, projectId),
        })
        .returning({ id: t.id });
      await logActivity(tx, ownerId, {
        entityType: "task",
        entityId: row!.id,
        action: "created",
        after: { projectId },
        summary: `${activityLabel("task", v.title)}: ${messages.activity.created}`,
      });
      return row!.id;
    }
    const [before] = await tx
      .select()
      .from(t)
      .where(and(live(t, ownerId), eq(t.id, v.id)));
    if (!before) throw new UserError(messages.trash.notFound);
    // Keep a pin from another day only if still pinned; unpin clears it.
    const myDayOn = v.pinToday ? (before.myDayOn ?? todayKey()) : null;
    await tx
      .update(t)
      .set({ ...values, myDayOn })
      .where(eq(t.id, v.id));
    if (before.status !== v.status) await applyStatus(tx, ownerId, before, v.status);
    else
      await logActivity(tx, ownerId, {
        entityType: "task",
        entityId: v.id,
        action: "updated",
        after: { projectId },
        summary: `${activityLabel("task", v.title)}: ${messages.activity.updatedFields.replace("{fields}", messages.tasks.details)}`,
      });
    return v.id;
  });
}

async function nextSort(tx: Tx, ownerId: string, projectId: string | null) {
  const [row] = await tx
    .select({ max: sql<number>`coalesce(max(${t.sortOrder}), -1)::int` })
    .from(t)
    .where(and(live(t, ownerId), projectId ? eq(t.projectId, projectId) : isNull(t.projectId)));
  return (row?.max ?? -1) + 1;
}

/** Status change with side effects: completedAt, and the next occurrence of a repeating task. */
async function applyStatus(tx: Tx, ownerId: string, before: typeof t.$inferSelect, status: Status) {
  const now = new Date();
  await tx
    .update(t)
    .set({ status, completedAt: status === "done" ? now : null })
    .where(eq(t.id, before.id));
  await logActivity(tx, ownerId, {
    entityType: "task",
    entityId: before.id,
    action: status === "done" ? "completed" : "status_changed",
    field: "status",
    before: before.status,
    after: status,
    summary: changeSummary(
      activityLabel("task", before.title),
      messages.tasks.statuses[before.status],
      messages.tasks.statuses[status],
    ),
  });

  if (status === "done" && before.isRecurring && before.recurrenceRule && before.dueAt) {
    const next = nextOccurrence(before.dueAt, before.recurrenceRule);
    if (next) {
      const [created] = await tx
        .insert(t)
        .values({
          ownerId,
          title: before.title,
          projectId: before.projectId,
          priority: before.priority,
          dueAt: next,
          isRecurring: true,
          recurrenceRule: before.recurrenceRule,
          sortOrder: before.sortOrder,
        })
        .returning({ id: t.id });
      // The series continues on the new task; this one is a finished occurrence.
      await tx.update(t).set({ isRecurring: false }).where(eq(t.id, before.id));
      const items = await tx
        .select({ text: s.checklistItems.text, sortOrder: s.checklistItems.sortOrder })
        .from(s.checklistItems)
        .where(and(live(s.checklistItems, ownerId), eq(s.checklistItems.taskId, before.id)));
      if (items.length) {
        await tx
          .insert(s.checklistItems)
          .values(items.map((i) => ({ ownerId, taskId: created!.id, ...i, done: false })));
      }
      await logActivity(tx, ownerId, {
        entityType: "task",
        entityId: created!.id,
        action: "created",
        after: { projectId: before.projectId, repeatOf: before.id },
        summary: `${activityLabel("task", before.title)}: ${messages.tasks.nextScheduled}`,
      });
    }
  }
}

export async function setTaskStatus(ownerId: string, id: string, status: Status) {
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(t)
      .where(and(live(t, ownerId), eq(t.id, id)));
    if (!before) throw new UserError(messages.trash.notFound);
    if (before.status !== status) await applyStatus(tx, ownerId, before, status);
  });
}

/** Quick-add due time: 17:00 today (Dhaka), or 23:59 once it's past 17:00, so it isn't born overdue. */
export function quickDue(now = new Date()): Date {
  const { start } = localDayBounds(now);
  const five = new Date(start.getTime() + 17 * 3_600_000);
  return now < five ? five : new Date(start.getTime() + (24 * 60 - 1) * 60_000);
}

export async function quickAddTask(ownerId: string, v: z.output<typeof quickTaskInput>) {
  const projectId = v.projectId || null;
  await assertProject(ownerId, projectId);
  const dueAt = v.due === "today" ? quickDue() : null;
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(t)
      .values({
        ownerId,
        title: v.title,
        projectId,
        dueAt,
        myDayOn: todayKey(),
        sortOrder: await nextSort(tx, ownerId, projectId),
      })
      .returning({ id: t.id });
    await logActivity(tx, ownerId, {
      entityType: "task",
      entityId: row!.id,
      action: "created",
      after: { projectId },
      summary: `${activityLabel("task", v.title)}: ${messages.activity.created}`,
    });
    return row!.id;
  });
}

export async function pinTask(ownerId: string, id: string, pinned: boolean) {
  const res = await db
    .update(t)
    .set({ myDayOn: pinned ? todayKey() : null })
    .where(and(live(t, ownerId), eq(t.id, id)))
    .returning({ id: t.id });
  if (!res.length) throw new UserError(messages.trash.notFound);
}

export async function reorderTasks(ownerId: string, orderedIds: string[]) {
  if (!orderedIds.length) return;
  await db.execute(sql`
    update ${t} set sort_order = o.pos
    from unnest(ARRAY[${sql.join(
      orderedIds.map((id) => sql`${id}`),
      sql`,`,
    )}]::uuid[]) with ordinality as o(id, pos)
    where ${t.id} = o.id and ${t.ownerId} = ${ownerId} and ${t.deletedAt} is null`);
}

/* Checklists */

export type ChecklistItem = { id: string; text: string; done: boolean; taskId: string | null };

export async function checklistFor(ownerId: string, projectId: string): Promise<ChecklistItem[]> {
  const c = s.checklistItems;
  return db
    .select({ id: c.id, text: c.text, done: c.done, taskId: c.taskId })
    .from(c)
    .leftJoin(t, eq(t.id, c.taskId))
    .where(
      and(
        live(c, ownerId),
        sql`(${c.projectId} = ${projectId} or (${t.projectId} = ${projectId} and ${t.deletedAt} is null))`,
      ),
    )
    .orderBy(asc(c.sortOrder), asc(c.createdAt));
}

export async function checklistForTasks(ownerId: string, taskIds: string[]) {
  if (!taskIds.length) return [];
  const c = s.checklistItems;
  return db
    .select({ id: c.id, text: c.text, done: c.done, taskId: c.taskId })
    .from(c)
    .where(and(live(c, ownerId), inArray(c.taskId, taskIds)))
    .orderBy(asc(c.sortOrder), asc(c.createdAt));
}

export async function addChecklistItem(
  ownerId: string,
  v: { projectId: string; taskId: string; text: string },
) {
  if (v.taskId) {
    const [task] = await db
      .select({ id: t.id })
      .from(t)
      .where(and(live(t, ownerId), eq(t.id, v.taskId)));
    if (!task) throw new UserError(messages.trash.notFound);
  } else await assertProject(ownerId, v.projectId);
  const c = s.checklistItems;
  await db.transaction(async (tx) => {
    const [max] = await tx
      .select({ m: sql<number>`coalesce(max(${c.sortOrder}), -1)::int` })
      .from(c)
      .where(
        and(live(c, ownerId), v.taskId ? eq(c.taskId, v.taskId) : eq(c.projectId, v.projectId)),
      );
    const [row] = await tx
      .insert(c)
      .values({
        ownerId,
        taskId: v.taskId || null,
        projectId: v.taskId ? null : v.projectId,
        text: v.text,
        sortOrder: (max?.m ?? -1) + 1,
      })
      .returning({ id: c.id });
    await logActivity(tx, ownerId, {
      entityType: "checklist",
      entityId: row!.id,
      action: "created",
      after: { projectId: v.projectId || null, taskId: v.taskId || null },
      summary: `${activityLabel("checklist", v.text)}: ${messages.activity.created}`,
    });
  });
}

export async function toggleChecklistItem(ownerId: string, id: string, done: boolean) {
  const c = s.checklistItems;
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(c)
      .set({ done })
      .where(and(live(c, ownerId), eq(c.id, id)))
      .returning({ id: c.id, text: c.text, projectId: c.projectId, taskId: c.taskId });
    if (!row) throw new UserError(messages.trash.notFound);
    await logActivity(tx, ownerId, {
      entityType: "checklist",
      entityId: id,
      action: done ? "completed" : "reopened",
      after: { projectId: row.projectId, taskId: row.taskId },
      summary: `${activityLabel("checklist", row.text)}: ${done ? messages.activity.completed : messages.activity.reopened}`,
    });
  });
}
