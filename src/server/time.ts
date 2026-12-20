import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import { fromLocalInput } from "@/lib/format";
import { messages } from "@/lib/i18n";
import { localDateKey, localDayBounds, todayKey } from "@/lib/time";
import {
  addDaysKey,
  MAX_ENTRY_SECONDS,
  parseDuration,
  secondsBetween,
  weekStart,
} from "@/lib/timekeeping";
import type { timeEntryInput, timerStartInput } from "@/lib/validation/time";
import { db, live, schema as s, UserError, type DbOrTx, type Tx, sqlTime } from "./core";

const te = s.timeEntries;
const t = messages.time;

export type RunningTimer = {
  id: string;
  startedAt: string;
  projectId: string | null;
  projectTitle: string | null;
  taskId: string | null;
  taskTitle: string | null;
  note: string | null;
};

/** The running timer, if any (at most one: a unique index guarantees it). */
export async function runningTimer(ownerId: string): Promise<RunningTimer | null> {
  const [r] = await db
    .select({
      id: te.id,
      startedAt: te.startedAt,
      projectId: te.projectId,
      projectTitle: s.projects.title,
      taskId: te.taskId,
      taskTitle: s.tasks.title,
      note: te.note,
    })
    .from(te)
    .leftJoin(s.projects, eq(s.projects.id, te.projectId))
    .leftJoin(s.tasks, eq(s.tasks.id, te.taskId))
    .where(and(live(te, ownerId), isNull(te.endedAt)));
  return r ? { ...r, startedAt: r.startedAt.toISOString() } : null;
}

/** Checks the project and task are the owner's, and fills the project in from the task. */
async function resolveTarget(tx: DbOrTx, ownerId: string, projectId: string, taskId: string) {
  let project: string | null = projectId || null;
  if (taskId) {
    const [task] = await tx
      .select({ projectId: s.tasks.projectId })
      .from(s.tasks)
      .where(and(live(s.tasks, ownerId), eq(s.tasks.id, taskId)));
    if (!task) throw new UserError(t.taskGone);
    if (project && task.projectId && task.projectId !== project) {
      throw new UserError(t.taskOtherProject);
    }
    project = project ?? task.projectId;
  }
  if (project) {
    const [p] = await tx
      .select({ id: s.projects.id })
      .from(s.projects)
      .where(and(live(s.projects, ownerId), eq(s.projects.id, project)));
    if (!p) throw new UserError(t.projectGone);
  }
  return { projectId: project, taskId: taskId || null };
}

/** Ends the running timer at `at` (default now). Returns its seconds, or null if none ran. */
async function stopRunning(tx: Tx, ownerId: string, at: Date): Promise<number | null> {
  const [run] = await tx
    .select({ id: te.id, startedAt: te.startedAt })
    .from(te)
    .where(and(live(te, ownerId), isNull(te.endedAt)))
    .for("update");
  if (!run) return null;
  if (at < run.startedAt) throw new UserError(t.stopBeforeStart);
  const seconds = secondsBetween(run.startedAt, at);
  await tx.update(te).set({ endedAt: at, seconds }).where(eq(te.id, run.id));
  return seconds;
}

/** Starts a timer. A running one is stopped at the same moment, so no time is lost or doubled. */
export async function startTimer(ownerId: string, v: z.output<typeof timerStartInput>) {
  return db.transaction(async (tx) => {
    const target = await resolveTarget(tx, ownerId, v.projectId, v.taskId);
    const now = new Date();
    await stopRunning(tx, ownerId, now);
    const [row] = await tx
      .insert(te)
      .values({
        ownerId,
        ...target,
        startedAt: now,
        note: v.note || null,
        // Time on a project is billable by default; personal time isn't.
        billable: target.projectId !== null,
      })
      .$returningId();
    return { id: row!.id };
  });
}

/** Stops the running timer now, or at a time you give (Dhaka time, not in the future). */
export async function stopTimer(ownerId: string, endAt: string) {
  return db.transaction(async (tx) => {
    const now = new Date();
    const at = endAt ? fromLocalInput(endAt) : now;
    if (!at) throw new UserError(messages.errors.date);
    if (at > now) throw new UserError(t.stopInFuture);
    const seconds = await stopRunning(tx, ownerId, at);
    if (seconds === null) throw new UserError(t.notRunning);
    return { seconds };
  });
}

/** Creates or edits a manual entry. Billed time can't change until it's taken off the invoice. */
export async function saveTimeEntry(ownerId: string, v: z.output<typeof timeEntryInput>) {
  return db.transaction(async (tx) => {
    const target = await resolveTarget(tx, ownerId, v.projectId, v.taskId);
    const startedAt = fromLocalInput(`${v.day}T${v.start}`);
    if (!startedAt) throw new UserError(messages.errors.date);
    const seconds = v.end
      ? secondsBetween(startedAt, fromLocalInput(`${v.day}T${v.end}`)!)
      : parseDuration(v.duration)!;
    if (seconds > MAX_ENTRY_SECONDS) throw new UserError(t.durationInvalid);
    const endedAt = new Date(startedAt.getTime() + seconds * 1000);
    if (startedAt > new Date()) throw new UserError(t.inFuture);
    const values = {
      ...target,
      startedAt,
      endedAt,
      seconds,
      note: v.note || null,
      billable: v.billable,
    };

    if (v.id) {
      const [old] = await tx
        .select({ endedAt: te.endedAt, invoiceItemId: te.invoiceItemId })
        .from(te)
        .where(and(live(te, ownerId), eq(te.id, v.id)));
      if (!old) throw new UserError(t.gone);
      if (!old.endedAt) throw new UserError(t.stopFirst);
      if (old.invoiceItemId) throw new UserError(t.billedLocked);
      await tx.update(te).set(values).where(eq(te.id, v.id));
      return { id: v.id };
    }
    const [row] = await tx
      .insert(te)
      .values({ ownerId, ...values })
      .$returningId();
    return { id: row!.id };
  });
}

export type TimeRow = {
  id: string;
  day: string;
  startedAt: string;
  endedAt: string | null;
  seconds: number;
  running: boolean;
  billable: boolean;
  note: string | null;
  projectId: string | null;
  projectTitle: string | null;
  clientId: string | null;
  clientName: string | null;
  taskId: string | null;
  taskTitle: string | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
};

/** Entries started between the Dhaka days `from` and `to` (inclusive), newest first. */
export async function listTime(
  ownerId: string,
  opts: { from: string; to: string; projectId?: string; clientId?: string },
): Promise<TimeRow[]> {
  const start = localDayBounds(fromLocalInput(`${opts.from}T12:00`)!).start;
  const end = localDayBounds(fromLocalInput(`${opts.to}T12:00`)!).end;
  return timeRows(
    ownerId,
    and(
      gte(te.startedAt, start),
      lt(te.startedAt, end),
      opts.projectId ? eq(te.projectId, opts.projectId) : undefined,
      opts.clientId ? eq(s.projects.clientId, opts.clientId) : undefined,
    ),
  );
}

/** All of a project's time, newest first. */
export async function projectTime(ownerId: string, projectId: string) {
  return timeRows(ownerId, eq(te.projectId, projectId));
}

async function timeRows(ownerId: string, where: ReturnType<typeof and>): Promise<TimeRow[]> {
  const now = new Date();
  const rows = await db
    .select({
      id: te.id,
      startedAt: te.startedAt,
      endedAt: te.endedAt,
      seconds: te.seconds,
      billable: te.billable,
      note: te.note,
      projectId: te.projectId,
      projectTitle: s.projects.title,
      clientId: s.projects.clientId,
      clientName: s.clients.name,
      taskId: te.taskId,
      taskTitle: s.tasks.title,
      invoiceId: s.invoices.id,
      invoiceNumber: s.invoices.number,
    })
    .from(te)
    .leftJoin(s.projects, eq(s.projects.id, te.projectId))
    .leftJoin(s.clients, eq(s.clients.id, s.projects.clientId))
    .leftJoin(s.tasks, eq(s.tasks.id, te.taskId))
    .leftJoin(s.invoiceItems, eq(s.invoiceItems.id, te.invoiceItemId))
    .leftJoin(
      s.invoices,
      and(eq(s.invoices.id, s.invoiceItems.invoiceId), isNull(s.invoices.deletedAt)),
    )
    .where(and(live(te, ownerId), where))
    .orderBy(desc(te.startedAt));
  return rows.map((r) => ({
    ...r,
    day: localDateKey(r.startedAt),
    startedAt: r.startedAt.toISOString(),
    endedAt: r.endedAt?.toISOString() ?? null,
    running: r.endedAt === null,
    seconds: r.seconds ?? secondsBetween(r.startedAt, now),
  }));
}

/** Seconds per project (ended entries only): total, billable, billable not yet billed. */
export async function timeByProject(ownerId: string, projectIds?: string[]) {
  if (projectIds && !projectIds.length) return new Map<string, never>();
  const rows = await db
    .select({
      projectId: te.projectId,
      total: sql<number>`coalesce(sum(${te.seconds}), 0)`.mapWith(Number),
      billable:
        sql<number>`coalesce(sum(case when ${te.billable} then ${te.seconds} else 0 end), 0)`.mapWith(
          Number,
        ),
      unbilled:
        sql<number>`coalesce(sum(case when ${te.billable} and ${te.invoiceItemId} is null then ${te.seconds} else 0 end), 0)`.mapWith(
          Number,
        ),
    })
    .from(te)
    .where(
      and(
        live(te, ownerId),
        sql`${te.endedAt} is not null`,
        projectIds ? inArray(te.projectId, projectIds) : undefined,
      ),
    )
    .groupBy(te.projectId);
  return new Map(rows.filter((r) => r.projectId).map((r) => [r.projectId!, r]));
}

/** Billable seconds this week (Sunday to now, Dhaka), counting a running billable timer. */
export async function billableThisWeek(ownerId: string, now = new Date()) {
  const startDay = weekStart(todayKey(now));
  const from = localDayBounds(fromLocalInput(`${startDay}T12:00`)!).start;
  const to = localDayBounds(fromLocalInput(`${addDaysKey(startDay, 6)}T12:00`)!).end;
  const [r] = await db
    .select({
      seconds:
        sql<number>`coalesce(sum(coalesce(${te.seconds}, timestampdiff(second, ${te.startedAt}, ${sqlTime(now)}))), 0)`.mapWith(
          Number,
        ),
    })
    .from(te)
    .where(
      and(live(te, ownerId), eq(te.billable, true), gte(te.startedAt, from), lt(te.startedAt, to)),
    );
  return r?.seconds ?? 0;
}

/** Projects and open tasks for the timer and time-entry pickers. */
export async function timeTargets(ownerId: string) {
  const [projects, tasks] = await Promise.all([
    db
      .select({ id: s.projects.id, title: s.projects.title, clientName: s.clients.name })
      .from(s.projects)
      .innerJoin(s.clients, eq(s.clients.id, s.projects.clientId))
      .leftJoin(s.projectStatuses, eq(s.projectStatuses.id, s.projects.statusId))
      .where(
        and(
          live(s.projects, ownerId),
          isNull(s.clients.deletedAt),
          sql`not coalesce(${s.projectStatuses.isClosed}, false)`,
        ),
      )
      .orderBy(asc(s.projects.title)),
    db
      .select({ id: s.tasks.id, title: s.tasks.title, projectId: s.tasks.projectId })
      .from(s.tasks)
      .where(and(live(s.tasks, ownerId), ne(s.tasks.status, "done")))
      .orderBy(asc(s.tasks.title)),
  ]);
  return { projects, tasks };
}
export type TimeTargets = Awaited<ReturnType<typeof timeTargets>>;
