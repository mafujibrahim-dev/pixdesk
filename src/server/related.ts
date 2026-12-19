import "server-only";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { activityLabel } from "@/lib/activity-summary";
import { messages } from "@/lib/i18n";
import { normalizeUrl } from "@/lib/validation/common";
import { db, live, logActivity, schema as s, UserError } from "./core";

/* Notes (client timeline), links (client or project), activity feed. */

export async function listNotes(ownerId: string, clientId: string) {
  return db
    .select({ id: s.clientNotes.id, body: s.clientNotes.body, createdAt: s.clientNotes.createdAt })
    .from(s.clientNotes)
    .where(and(live(s.clientNotes, ownerId), eq(s.clientNotes.clientId, clientId)))
    .orderBy(desc(s.clientNotes.createdAt));
}

async function assertLive(ownerId: string, kind: "client" | "project", id: string) {
  const table = kind === "client" ? s.clients : s.projects;
  const [row] = await db
    .select({ id: table.id })
    .from(table)
    .where(and(live(table, ownerId), eq(table.id, id)));
  if (!row) throw new UserError(messages.trash.notFound);
}

export async function addNote(ownerId: string, clientId: string, body: string) {
  await assertLive(ownerId, "client", clientId);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(s.clientNotes)
      .values({ ownerId, clientId, body })
      .returning({ id: s.clientNotes.id });
    await logActivity(tx, ownerId, {
      entityType: "note",
      entityId: row!.id,
      action: "created",
      after: { clientId },
      summary: `${activityLabel("note", body)}: ${messages.activity.created}`,
    });
    return row!.id;
  });
}

export async function listLinks(
  ownerId: string,
  parent: { clientId?: string; projectId?: string },
) {
  return db
    .select({
      id: s.attachments.id,
      label: s.attachments.label,
      url: s.attachments.url,
      createdAt: s.attachments.createdAt,
    })
    .from(s.attachments)
    .where(
      and(
        live(s.attachments, ownerId),
        parent.projectId
          ? eq(s.attachments.projectId, parent.projectId)
          : eq(s.attachments.clientId, parent.clientId ?? ""),
      ),
    )
    .orderBy(desc(s.attachments.createdAt));
}

export async function addLink(
  ownerId: string,
  v: { clientId?: string; projectId?: string; label: string; url: string },
) {
  if (v.projectId) await assertLive(ownerId, "project", v.projectId);
  else if (v.clientId) await assertLive(ownerId, "client", v.clientId);
  else throw new UserError(messages.errors.invalid);
  const url = normalizeUrl(v.url);
  const label = v.label || new URL(url).hostname;
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(s.attachments)
      .values({
        ownerId,
        clientId: v.projectId ? null : v.clientId,
        projectId: v.projectId ?? null,
        label,
        url,
      })
      .returning({ id: s.attachments.id });
    await logActivity(tx, ownerId, {
      entityType: "link",
      entityId: row!.id,
      action: "created",
      after: { url, clientId: v.clientId ?? null, projectId: v.projectId ?? null },
      summary: `${activityLabel("link", label)}: ${messages.activity.created}`,
    });
    return row!.id;
  });
}

export type ActivityItem = {
  id: string;
  summary: string;
  createdAt: Date;
  entityType: string;
  /** "API: n8n", "Telegram"… null for changes made in the app. */
  source: string | null;
};

/**
 * Activity feed. With `clientId`: the client, its projects, and their notes/links/tasks
 * (matched by entity id, or by ids recorded in the row's `after`).
 */
export async function listActivity(
  ownerId: string,
  opts: { clientId?: string; projectId?: string; limit?: number } = {},
): Promise<ActivityItem[]> {
  const a = s.activityLog;
  let scope;
  if (opts.clientId || opts.projectId) {
    const projectIds = opts.projectId
      ? [opts.projectId]
      : (
          await db
            .select({ id: s.projects.id })
            .from(s.projects)
            .where(and(eq(s.projects.ownerId, ownerId), eq(s.projects.clientId, opts.clientId!)))
        ).map((r) => r.id);
    const taskIds = projectIds.length
      ? (
          await db
            .select({ id: s.tasks.id })
            .from(s.tasks)
            .where(and(eq(s.tasks.ownerId, ownerId), inArray(s.tasks.projectId, projectIds)))
        ).map((r) => r.id)
      : [];
    const ids = [...(opts.clientId ? [opts.clientId] : []), ...projectIds, ...taskIds];
    const conditions = [inArray(a.entityId, ids)];
    if (opts.clientId) conditions.push(eq(sqlAfter("clientId"), opts.clientId));
    for (const pid of projectIds) conditions.push(eq(sqlAfter("projectId"), pid));
    scope = or(...conditions);
  }
  return db
    .select({
      id: a.id,
      summary: a.summary,
      createdAt: a.createdAt,
      entityType: a.entityType,
      source: a.source,
    })
    .from(a)
    .where(and(eq(a.ownerId, ownerId), scope))
    .orderBy(desc(a.createdAt))
    .limit(opts.limit ?? 30);
}

function sqlAfter(key: string) {
  return sql<string>`${s.activityLog.after}->>${key}`;
}
