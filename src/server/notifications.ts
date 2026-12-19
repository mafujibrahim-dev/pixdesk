import "server-only";
import { and, desc, eq, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { deadlineReminder } from "@/lib/calendar";
import { formatDate, formatTime } from "@/lib/format";
import { addDaysKey, hoursText, LONG_RUNNING_SECONDS } from "@/lib/timekeeping";
import { fill, messages } from "@/lib/i18n";
import { DEFAULT_WORK_DAYS, localDateKey, todayKey } from "@/lib/time";
import { dailyBackup } from "./backup";
import { db, live, schema as s } from "./core";
import { listClients } from "./clients";
import { followUpsDue, splitMyDay } from "@/lib/day";
import { runExpenseRepeats } from "./expenses";
import { overdueInvoices } from "./invoices";
import { runRetainers, type RetainerDraft } from "./retainers";
import { myDayTasks } from "./tasks";

const t = messages.notifications;
const SYNC_EVERY_MS = 5 * 60_000;

type NewNotification = typeof s.notifications.$inferInsert;

/**
 * Creates reminders for tasks due today, overdue tasks and follow-ups due.
 * Each reminder has a dedupe key, so running this again never repeats one.
 * Throttled: runs at most every 5 minutes unless something changed (see `notificationsStale`).
 */
export async function syncNotifications(ownerId: string, now = new Date(), force = false) {
  const [settings] = await db
    .select({ syncedAt: s.settings.notificationsSyncedAt, workDays: s.settings.workDays })
    .from(s.settings)
    .where(eq(s.settings.ownerId, ownerId));
  const syncedAt = settings?.syncedAt;
  if (!force && syncedAt && now.getTime() - syncedAt.getTime() < SYNC_EVERY_MS) return;

  const today = todayKey(now);
  // Retainer drafts and monthly expenses are due on Dhaka days; the same throttle covers them.
  // A failure here must never break the bell: it's retried on the next sync.
  let drafts: RetainerDraft[] = [];
  try {
    drafts = await runRetainers(ownerId, today);
  } catch (err) {
    console.error("retainers failed", err);
  }
  try {
    await runExpenseRepeats(ownerId, today);
  } catch (err) {
    console.error("expense repeats failed", err);
  }
  // The daily backup to Storage. Never blocks or breaks the bell; retried on the next sync.
  void dailyBackup(ownerId, today).catch((err) => console.error("daily backup failed", err));
  const [tasks, clients, invoices, deadlines, longTimers] = await Promise.all([
    myDayTasks(ownerId, now),
    listClients(ownerId),
    overdueInvoices(ownerId, today),
    upcomingDeadlines(ownerId, today),
    longTimersOf(ownerId, now),
  ]);
  const workDays = settings?.workDays ?? [...DEFAULT_WORK_DAYS];
  const day = splitMyDay(tasks, now);
  const rows: NewNotification[] = [];

  for (const task of day.today) {
    rows.push({
      ownerId,
      type: "task_due_today",
      title: fill(t.dueToday, { title: task.title }),
      body: [
        task.dueAt ? formatTime(task.dueAt) : null,
        task.projectTitle ?? messages.tasks.personal,
      ]
        .filter(Boolean)
        .join(" · "),
      link: task.projectId ? `/projects/${task.projectId}` : "/my-day",
      entityType: "task",
      entityId: task.id,
      dedupeKey: `task_due_today:${task.id}:${today}`,
    });
  }
  for (const task of day.overdue) {
    rows.push({
      ownerId,
      type: "task_overdue",
      title: fill(t.overdue, { title: task.title }),
      body: task.projectTitle ?? messages.tasks.personal,
      link: task.projectId ? `/projects/${task.projectId}` : "/my-day",
      entityType: "task",
      entityId: task.id,
      // One reminder per due date: moving the date creates a fresh one.
      dedupeKey: `task_overdue:${task.id}:${task.dueAt ? localDateKey(task.dueAt) : today}`,
    });
  }
  for (const c of followUpsDue(clients, now)) {
    rows.push({
      ownerId,
      type: "follow_up",
      title: fill(t.followUp, { name: c.name }),
      body: c.company,
      link: `/clients/${c.id}`,
      entityType: "client",
      entityId: c.id,
      dedupeKey: `follow_up:${c.id}:${c.nextFollowUpAt!.toISOString()}`,
    });
  }

  for (const d of drafts) {
    rows.push({
      ownerId,
      type: "retainer_draft",
      title: fill(t.retainerDraft, { number: d.number, client: d.clientName }),
      body: t.retainerDraftBody,
      link: `/invoices/${d.invoiceId}`,
      entityType: "invoice",
      entityId: d.invoiceId,
      dedupeKey: `retainer_draft:${d.invoiceId}`,
    });
  }
  for (const inv of invoices) {
    rows.push({
      ownerId,
      type: "invoice_overdue",
      title: fill(t.invoiceOverdue, { number: inv.number }),
      body: inv.clientName,
      link: `/invoices/${inv.id}`,
      entityType: "invoice",
      entityId: inv.id,
      // Once per due date: a new due date gives a new reminder.
      dedupeKey: `invoice_overdue:${inv.id}:${inv.dueDate}`,
    });
  }

  for (const d of deadlines) {
    const r = deadlineReminder(d.id, d.deadline, today, workDays);
    if (!r) continue;
    const title =
      r.kind === "soon" ? t.deadlineSoon : r.kind === "today" ? t.deadlineToday : t.deadlineOverdue;
    rows.push({
      ownerId,
      type: `deadline_${r.kind}`,
      title: fill(title, { title: d.title }),
      body: fill(t.deadlineSoonBody, { date: formatDate(d.deadline), client: d.client }),
      link: `/projects/${d.id}`,
      entityType: "project",
      entityId: d.id,
      dedupeKey: r.key,
    });
  }
  for (const e of longTimers) {
    rows.push({
      ownerId,
      type: "timer_long",
      title: fill(t.timerLong, {
        hours: hoursText(Math.floor((now.getTime() - e.startedAt.getTime()) / 1000)),
        title: e.label ?? messages.tasks.personal,
      }),
      body: t.timerLongBody,
      link: "/time",
      entityType: "time_entry",
      entityId: e.id,
      dedupeKey: `timer_long:${e.id}`,
    });
  }

  await db.transaction(async (tx) => {
    if (rows.length) {
      await tx
        .insert(s.notifications)
        .values(rows)
        .onConflictDoNothing({ target: [s.notifications.ownerId, s.notifications.dedupeKey] });
    }
    await tx
      .insert(s.settings)
      .values({ ownerId, notificationsSyncedAt: now })
      .onConflictDoUpdate({ target: s.settings.ownerId, set: { notificationsSyncedAt: now } });
  });
}

/** Open projects with a deadline up to the next 7 days (overdue ones included). */
export async function upcomingDeadlines(ownerId: string, today: string) {
  const p = s.projects;
  const rows = await db
    .select({ id: p.id, title: p.title, deadline: p.deadline, client: s.clients.name })
    .from(p)
    .innerJoin(s.clients, eq(s.clients.id, p.clientId))
    .leftJoin(s.projectStatuses, eq(s.projectStatuses.id, p.statusId))
    .where(
      and(
        live(p, ownerId),
        live(s.clients, ownerId),
        isNotNull(p.deadline),
        lte(p.deadline, addDaysKey(today, 7)),
        sql`coalesce(${s.projectStatuses.isClosed}, false) = false`,
      ),
    );
  return rows.map((r) => ({ ...r, deadline: r.deadline! }));
}

/** Timers still running after LONG_RUNNING_SECONDS. */
async function longTimersOf(ownerId: string, now: Date) {
  const e = s.timeEntries;
  return db
    .select({
      id: e.id,
      startedAt: e.startedAt,
      label: sql<string | null>`coalesce(${s.tasks.title}, ${s.projects.title})`,
    })
    .from(e)
    .leftJoin(s.tasks, eq(s.tasks.id, e.taskId))
    .leftJoin(s.projects, eq(s.projects.id, e.projectId))
    .where(
      and(
        live(e, ownerId),
        isNull(e.endedAt),
        lt(e.startedAt, new Date(now.getTime() - LONG_RUNNING_SECONDS * 1000)),
      ),
    );
}

export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  createdAt: Date;
  unread: boolean;
  important: boolean;
};

/**
 * Latest reminders. A reminder about a task that is now done counts as read; one about
 * a task or client in Trash (or deleted for good) is hidden.
 */
export async function listNotifications(ownerId: string, limit = 20) {
  const n = s.notifications;
  const rows = await db
    .select({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      link: n.link,
      createdAt: n.createdAt,
      readAt: n.readAt,
      taskStatus: s.tasks.status,
      timerEnded: s.timeEntries.endedAt,
      priority: s.tasks.priority,
    })
    .from(n)
    .leftJoin(s.tasks, and(eq(n.entityType, "task"), eq(s.tasks.id, n.entityId)))
    .leftJoin(s.clients, and(eq(n.entityType, "client"), eq(s.clients.id, n.entityId)))
    .leftJoin(s.projects, and(eq(n.entityType, "project"), eq(s.projects.id, n.entityId)))
    .leftJoin(s.timeEntries, and(eq(n.entityType, "time_entry"), eq(s.timeEntries.id, n.entityId)))
    .where(
      and(
        eq(n.ownerId, ownerId),
        isNull(n.deletedAt),
        // Hide reminders whose task or client is in Trash or deleted for good.
        or(
          isNull(n.entityType),
          ne(n.entityType, "task"),
          and(isNotNull(s.tasks.id), isNull(s.tasks.deletedAt)),
        ),
        or(
          isNull(n.entityType),
          ne(n.entityType, "client"),
          and(isNotNull(s.clients.id), isNull(s.clients.deletedAt)),
        ),
        or(
          isNull(n.entityType),
          ne(n.entityType, "project"),
          and(isNotNull(s.projects.id), isNull(s.projects.deletedAt)),
        ),
      ),
    )
    .orderBy(desc(n.createdAt))
    .limit(limit);

  const items: NotificationItem[] = rows.map((r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    body: r.body,
    link: r.link,
    createdAt: r.createdAt,
    // A timer warning counts as read once that timer is stopped.
    unread: r.readAt === null && r.taskStatus !== "done" && r.timerEnded === null,
    important: r.priority === "high" || r.priority === "urgent",
  }));
  return { items, unread: items.filter((i) => i.unread).length };
}

export async function markNotificationRead(ownerId: string, id: string) {
  await db
    .update(s.notifications)
    .set({ readAt: sql`now()` })
    .where(
      and(
        eq(s.notifications.ownerId, ownerId),
        eq(s.notifications.id, id),
        isNull(s.notifications.readAt),
      ),
    );
}

export async function markAllNotificationsRead(ownerId: string) {
  await db
    .update(s.notifications)
    .set({ readAt: sql`now()` })
    .where(and(eq(s.notifications.ownerId, ownerId), isNull(s.notifications.readAt)));
}
