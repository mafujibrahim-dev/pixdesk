/**
 * Demo data lives next to real data in the same project. Every row the seed creates is marked
 * `is_demo` (clients, projects, tasks); everything else hangs off those rows. This removes exactly
 * that, and never touches real rows.
 */
import { and, eq, inArray, or, sql as dsql } from "drizzle-orm";
import type { PgTransaction } from "drizzle-orm/pg-core";
import type { connect } from "./lib";
import { schema as s } from "./lib";

type Db = ReturnType<typeof connect>["db"];
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0] | PgTransaction<never, never, never>;

/** Marks every client, project and task created in the current transaction as demo data. */
export async function markCreatedInThisTransactionAsDemo(tx: Tx, ownerId: string) {
  // now() is fixed for the whole transaction, and created_at defaults to now().
  for (const table of [s.clients, s.projects, s.tasks]) {
    await tx
      .update(table)
      .set({ isDemo: true })
      .where(and(eq(table.ownerId, ownerId), dsql`${table.createdAt} = now()`));
  }
}

/** Hard-deletes demo rows and everything attached to them. Returns how many of each went. */
export async function removeDemoData(tx: Tx, ownerId: string) {
  const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

  const clientIds = ids(
    await tx
      .select({ id: s.clients.id })
      .from(s.clients)
      .where(and(eq(s.clients.ownerId, ownerId), eq(s.clients.isDemo, true))),
  );
  const projectIds = ids(
    await tx
      .select({ id: s.projects.id })
      .from(s.projects)
      .where(
        and(
          eq(s.projects.ownerId, ownerId),
          clientIds.length
            ? or(eq(s.projects.isDemo, true), inArray(s.projects.clientId, clientIds))
            : eq(s.projects.isDemo, true),
        ),
      ),
  );
  const taskIds = ids(
    await tx
      .select({ id: s.tasks.id })
      .from(s.tasks)
      .where(
        and(
          eq(s.tasks.ownerId, ownerId),
          projectIds.length
            ? or(eq(s.tasks.isDemo, true), inArray(s.tasks.projectId, projectIds))
            : eq(s.tasks.isDemo, true),
        ),
      ),
  );

  const all = [...clientIds, ...projectIds, ...taskIds];
  if (all.length === 0) return { clients: 0, projects: 0, tasks: 0 };

  // Child rows' own ids also appear in the activity log.
  const childIds = [
    ...(clientIds.length
      ? ids(
          await tx
            .select({ id: s.clientNotes.id })
            .from(s.clientNotes)
            .where(inArray(s.clientNotes.clientId, clientIds)),
        )
      : []),
  ];
  const entityIds = [...all, ...childIds];

  await tx
    .delete(s.activityLog)
    .where(and(eq(s.activityLog.ownerId, ownerId), inArray(s.activityLog.entityId, entityIds)));
  await tx
    .delete(s.notifications)
    .where(and(eq(s.notifications.ownerId, ownerId), inArray(s.notifications.entityId, entityIds)));
  // Tasks cascade to their checklist items; projects cascade to tasks, checklists, updates, links.
  if (taskIds.length) await tx.delete(s.tasks).where(inArray(s.tasks.id, taskIds));
  if (projectIds.length) await tx.delete(s.projects).where(inArray(s.projects.id, projectIds));
  if (clientIds.length) {
    await tx.delete(s.clientNotes).where(inArray(s.clientNotes.clientId, clientIds));
    await tx.delete(s.attachments).where(inArray(s.attachments.clientId, clientIds));
    await tx.delete(s.clients).where(inArray(s.clients.id, clientIds));
  }
  return { clients: clientIds.length, projects: projectIds.length, tasks: taskIds.length };
}
