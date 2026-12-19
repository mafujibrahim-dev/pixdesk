import "server-only";
import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { z } from "zod";
import { db, schema } from "@/db";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { eventForActivity } from "@/lib/webhook-events";
import { currentSource } from "./context";

export { db, schema };
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;

export type ActionResult<T = undefined> =
  { ok: true; data: T } | { ok: false; error: string; fieldErrors?: Record<string, string> };

/** Rows that belong to the owner and are not in Trash. Drizzle bypasses RLS: always use this. */
export function live(table: { ownerId: PgColumn; deletedAt: PgColumn }, ownerId: string): SQL {
  return and(eq(table.ownerId, ownerId), isNull(table.deletedAt))!;
}

/** Owned rows, including ones in Trash. */
export function owned(table: { ownerId: PgColumn }, ownerId: string): SQL {
  return eq(table.ownerId, ownerId);
}

export type EntityType =
  | "client"
  | "project"
  | "task"
  | "note"
  | "link"
  | "update"
  | "checklist"
  | "payment"
  | "invoice"
  | "expense"
  | "retainer"
  | "time"
  | "revision"
  | "template"
  | "vault";

/** Activity rows can also be about things that never go to Trash (keys, webhooks, imports). */
export type ActivityEntity = EntityType | "api_key" | "webhook" | "inbound_link" | "import";

/**
 * Writes one activity-log row. `summary` follows "Entity: Before → After". Changes that are
 * webhook events (client.created, payment.received…) also get an outbox row in the same
 * transaction, so an event exists exactly when its change was committed.
 */
export async function logActivity(
  tx: DbOrTx,
  ownerId: string,
  entry: {
    entityType: ActivityEntity;
    entityId: string;
    action: string;
    summary: string;
    field?: string;
    before?: unknown;
    after?: unknown;
  },
) {
  await tx.insert(schema.activityLog).values({
    ownerId,
    entityType: entry.entityType,
    entityId: entry.entityId,
    action: entry.action,
    field: entry.field ?? null,
    before: entry.before === undefined ? null : entry.before,
    after: entry.after === undefined ? null : entry.after,
    summary: entry.summary,
    source: currentSource(),
  });
  const event = eventForActivity(entry);
  if (event) {
    eventsWaiting = true;
    await tx.insert(schema.webhookEvents).values({
      ownerId,
      type: event.type,
      entityType: entry.entityType,
      entityId: entry.entityId,
      previous: event.previous,
      // now() is the same for every row in a transaction; this keeps events in order.
      createdAt: sql`clock_timestamp()`,
    });
  }
}

/**
 * Wraps every Server Action: checks the session, validates input with Zod, runs `fn`,
 * refreshes cached pages, and turns failures into a friendly message (never a stack trace).
 */
export async function action<S extends z.ZodType, T>(
  inputSchema: S,
  input: unknown,
  fn: (data: z.infer<S>, ownerId: string) => Promise<T | ActionResult<T>>,
  /** Read-only actions (search) skip the page refresh. */
  opts: { revalidate?: boolean } = {},
): Promise<ActionResult<T>> {
  const owner = await requireOwner();
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".");
      if (key && !fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: messages.errors.invalid, fieldErrors };
  }
  try {
    const out = await fn(parsed.data, owner.id);
    if (opts.revalidate !== false) revalidatePath("/", "layout");
    kickWebhooks();
    if (out && typeof out === "object" && "ok" in out) return out as ActionResult<T>;
    return { ok: true, data: out as T };
  } catch (err) {
    if (err instanceof UserError) return { ok: false, error: err.message };
    console.error("[action]", err);
    return { ok: false, error: messages.errors.generic };
  }
}

let eventsWaiting = false;

/**
 * After a request that wrote webhook events: send them once the response is out (the scheduler
 * would also pick them up within a minute). Outside a request it sends straight away.
 */
export function kickWebhooks() {
  if (!eventsWaiting) return;
  eventsWaiting = false;
  const send = () => import("./webhooks").then((m) => m.dispatchWebhooks());
  try {
    after(send);
  } catch {
    // Not in a request (the Telegram poller, the scheduler): send now, in the background.
    void send();
  }
}

/** Makes the next page load re-check reminders (after a task or follow-up changes). */
export async function notificationsStale(tx: DbOrTx, ownerId: string) {
  await tx
    .update(schema.settings)
    .set({ notificationsSyncedAt: null })
    .where(eq(schema.settings.ownerId, ownerId));
}

/** Runs `work`, then marks reminders for re-check. For actions that touch due dates or follow-ups. */
export async function withReminderCheck<T>(ownerId: string, work: Promise<T>): Promise<T> {
  const out = await work;
  await notificationsStale(db, ownerId);
  return out;
}

/** An error whose message is safe and useful to show to the user. */
export class UserError extends Error {}
