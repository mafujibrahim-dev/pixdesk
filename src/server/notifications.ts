import "server-only";
import { and, desc, eq, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { formatTime } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { localDateKey, todayKey } from "@/lib/time";
import { db, schema as s } from "./core";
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
    .select({ syncedAt: s.settings.notificationsSyncedAt })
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
  const [tasks, clients, invoices] = await Promise.all([
    myDayTasks(ownerId, now),
    listClients(ownerId),
    overdueInvoices(ownerId, today),
  ]);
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
      priority: s.tasks.priority,
    })
    .from(n)
    .leftJoin(s.tasks, and(eq(n.entityType, "task"), eq(s.tasks.id, n.entityId)))
    .leftJoin(s.clients, and(eq(n.entityType, "client"), eq(s.clients.id, n.entityId)))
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
    unread: r.readAt === null && r.taskStatus !== "done",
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
