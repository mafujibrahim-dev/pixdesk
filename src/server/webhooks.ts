import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { publicEnv } from "@/lib/env";
import { fill, messages } from "@/lib/i18n";
import { decrypt, encrypt } from "@/lib/vault-crypto";
import {
  isSuccess,
  MAX_ATTEMPTS,
  newWebhookSecret,
  nextRetry,
  PAUSE_AFTER_MS,
  SIGNATURE_HEADER,
  signatureHeader,
  TEST_EVENT,
  WEBHOOK_EVENTS,
  webhookUrlProblem,
} from "@/lib/webhooks";
import { clientOut } from "./api/clients";
import { invoiceOut } from "./api/invoices";
import { paymentOut } from "./api/payments";
import { projectOut } from "./api/projects";
import { findTask, taskOut } from "./api/tasks";
import { getClient } from "./clients";
import {
  db,
  live,
  logActivity,
  owned,
  schema as s,
  UserError,
  matched,
  keepExisting,
} from "./core";
import { getInvoice } from "./invoices";
import { listPayments } from "./payments";
import { getProject, statusOptions } from "./projects";
import { vaultKeys } from "./vault";

const e = s.webhookEndpoints;
const ev = s.webhookEvents;
const d = s.webhookDeliveries;
const t = messages.webhooks;

const aad = (endpointId: string) => `${endpointId}:webhook_secret`;
const production = () => process.env.NODE_ENV === "production";

/* ------------------------------------------------------------------ */
/* Endpoints                                                           */
/* ------------------------------------------------------------------ */

export type EndpointItem = {
  id: string;
  name: string;
  url: string;
  events: string[];
  active: boolean;
  failingSince: Date | null;
  lastSuccessAt: Date | null;
  createdAt: Date;
  pending: number;
  failed: number;
};

export async function listEndpoints(ownerId: string): Promise<EndpointItem[]> {
  const rows = await db
    .select({
      id: e.id,
      name: e.name,
      url: e.url,
      events: e.events,
      active: e.active,
      failingSince: e.failingSince,
      lastSuccessAt: e.lastSuccessAt,
      createdAt: e.createdAt,
      pending: sql<number>`(select count(*) from ${d} where ${d.endpointId} = ${e.id} and ${d.status} = 'pending')`,
      failed: sql<number>`(select count(*) from ${d} where ${d.endpointId} = ${e.id} and ${d.status} = 'failed')`,
    })
    .from(e)
    .where(live(e, ownerId))
    .orderBy(asc(e.createdAt));
  return rows;
}

function checkUrl(url: string) {
  const problem = webhookUrlProblem(url, production());
  if (problem) throw new UserError(t.urlProblems[problem as keyof typeof t.urlProblems]);
}

function cleanEvents(events: string[]) {
  const list = WEBHOOK_EVENTS.filter((x) => events.includes(x));
  if (!list.length) throw new UserError(t.eventsRequired);
  return list;
}

/** Creates or edits an endpoint. A new one returns its signing secret, shown once. */
export async function saveEndpoint(
  ownerId: string,
  v: { id?: string; name: string; url: string; events: string[] },
): Promise<{ id: string; secret: string | null }> {
  checkUrl(v.url);
  const events = cleanEvents(v.events);
  if (v.id) {
    const res = await db
      .update(e)
      .set({ name: v.name, url: v.url, events })
      .where(and(live(e, ownerId), eq(e.id, v.id)));
    if (!matched(res)) throw new UserError(messages.trash.notFound);
    return { id: v.id, secret: null };
  }
  const keys = vaultKeys();
  const secret = newWebhookSecret();
  const id = crypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(e).values({
      id,
      ownerId,
      name: v.name,
      url: v.url,
      events,
      secretCipher: encrypt(secret, keys[0]!, aad(id)),
    });
    await logActivity(tx, ownerId, {
      entityType: "webhook",
      entityId: id,
      action: "created",
      summary: fill(t.activityCreated, { name: v.name }),
    });
  });
  return { id, secret };
}

/** A new signing secret (the old one stops working at once). Shown once. */
export async function rollSecret(ownerId: string, id: string) {
  const keys = vaultKeys();
  const secret = newWebhookSecret();
  const res = await db
    .update(e)
    .set({ secretCipher: encrypt(secret, keys[0]!, aad(id)) })
    .where(and(live(e, ownerId), eq(e.id, id)));
  if (!matched(res)) throw new UserError(messages.trash.notFound);
  return { secret };
}

/** Pause or resume. Resuming clears the failure clock and retries what's waiting now. */
export async function setEndpointActive(ownerId: string, id: string, active: boolean) {
  await db.transaction(async (tx) => {
    const res = await tx
      .update(e)
      .set(active ? { active, failingSince: null } : { active })
      .where(and(live(e, ownerId), eq(e.id, id)));
    if (!matched(res)) throw new UserError(messages.trash.notFound);
    if (active) {
      await tx
        .update(d)
        .set({ nextAttemptAt: sql`now(3)` })
        .where(and(eq(d.endpointId, id), eq(d.status, "pending")));
    }
  });
}

export async function deleteEndpoint(ownerId: string, id: string) {
  await db.transaction(async (tx) => {
    const where = and(live(e, ownerId), eq(e.id, id));
    const [row] = await tx.select({ name: e.name }).from(e).where(where).for("update");
    if (!row) throw new UserError(messages.trash.notFound);
    await tx.update(e).set({ deletedAt: new Date(), active: false }).where(where);
    await logActivity(tx, ownerId, {
      entityType: "webhook",
      entityId: id,
      action: "deleted",
      summary: fill(t.activityDeleted, { name: row.name }),
    });
  });
}

export type DeliveryItem = {
  id: string;
  type: string;
  status: string;
  attempts: number;
  lastStatus: number | null;
  lastError: string | null;
  createdAt: Date;
  deliveredAt: Date | null;
  nextAttemptAt: Date;
  canResend: boolean;
};

export async function listDeliveries(ownerId: string, endpointId: string, limit = 30) {
  const rows = await db
    .select({
      id: d.id,
      type: d.type,
      status: d.status,
      attempts: d.attempts,
      lastStatus: d.lastStatus,
      lastError: d.lastError,
      createdAt: d.createdAt,
      deliveredAt: d.deliveredAt,
      nextAttemptAt: d.nextAttemptAt,
      eventId: d.eventId,
    })
    .from(d)
    .where(and(owned(d, ownerId), eq(d.endpointId, endpointId)))
    .orderBy(desc(d.createdAt))
    .limit(limit);
  return rows.map(({ eventId, ...r }): DeliveryItem => ({ ...r, canResend: eventId !== null }));
}

/** Sends a delivery again from the start (same event id, so receivers can spot repeats). */
export async function resendDelivery(ownerId: string, id: string) {
  const res = await db
    .update(d)
    .set({ status: "pending", attempts: 0, nextAttemptAt: sql`now(3)`, lastError: null })
    .where(and(owned(d, ownerId), eq(d.id, id), sql`${d.eventId} is not null`));
  if (!matched(res)) throw new UserError(messages.trash.notFound);
  await deliverDue();
}

/* ------------------------------------------------------------------ */
/* Sending                                                             */
/* ------------------------------------------------------------------ */

type SendResult = { status: number | null; error: string | null };

async function post(
  endpoint: { id: string; url: string; secretCipher: string },
  body: string,
  headers: Record<string, string>,
): Promise<SendResult> {
  if (webhookUrlProblem(endpoint.url, production()))
    return { status: null, error: "URL not allowed" };
  let secret: string;
  try {
    secret = decrypt(endpoint.secretCipher, vaultKeys(), aad(endpoint.id));
  } catch {
    return { status: null, error: "Signing secret can't be read (VAULT_KEY changed?)" };
  }
  const ts = Math.floor(Date.now() / 1000);
  try {
    const res = await fetch(endpoint.url, {
      method: "POST",
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "PixDesk-Webhooks/1",
        [SIGNATURE_HEADER]: signatureHeader(secret, ts, body),
        ...headers,
      },
    });
    await res.body?.cancel().catch(() => {});
    return { status: res.status, error: isSuccess(res.status) ? null : `HTTP ${res.status}` };
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    const error = name === "TimeoutError" ? "Timed out after 10 s" : (err as Error)?.message;
    return { status: null, error: String(error ?? "Request failed").slice(0, 300) };
  }
}

function eventBody(x: {
  id: string;
  type: string;
  createdAt: Date;
  data: unknown;
  previous: unknown;
}) {
  return JSON.stringify({
    id: x.id,
    type: x.type,
    createdAt: x.createdAt.toISOString(),
    data: x.data,
    ...(x.previous ? { previous: x.previous } : {}),
  });
}

/** Sends a test event now and records it in the delivery log. */
export async function sendTest(ownerId: string, endpointId: string) {
  const [endpoint] = await db
    .select({ id: e.id, url: e.url, secretCipher: e.secretCipher, name: e.name })
    .from(e)
    .where(and(live(e, ownerId), eq(e.id, endpointId)));
  if (!endpoint) throw new UserError(messages.trash.notFound);
  const deliveryId = crypto.randomUUID();
  const body = eventBody({
    id: crypto.randomUUID(),
    type: TEST_EVENT,
    createdAt: new Date(),
    data: { message: t.testMessage, endpoint: endpoint.name },
    previous: null,
  });
  const res = await post(endpoint, body, {
    "PixDesk-Event": TEST_EVENT,
    "PixDesk-Delivery": deliveryId,
  });
  const ok = res.status !== null && isSuccess(res.status);
  await db.insert(d).values({
    id: deliveryId,
    ownerId,
    endpointId,
    eventId: null,
    type: TEST_EVENT,
    status: ok ? "delivered" : "failed",
    attempts: 1,
    lastStatus: res.status,
    lastError: res.error,
    deliveredAt: ok ? new Date() : null,
  });
  if (ok)
    await db
      .update(e)
      .set({ failingSince: null, lastSuccessAt: new Date() })
      .where(eq(e.id, endpointId));
  return res;
}

/* ------------------------------------------------------------------ */
/* Dispatcher: outbox → deliveries → HTTP                               */
/* ------------------------------------------------------------------ */

/** The object an event is about, frozen when the event is fanned out. */
async function snapshot(ownerId: string, entityType: string, entityId: string, previous: unknown) {
  const origin = publicEnv.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  switch (entityType) {
    case "client": {
      const c = await getClient(ownerId, entityId);
      return { data: c ? clientOut(c) : { id: entityId }, previous };
    }
    case "project": {
      const p = await getProject(ownerId, entityId);
      const prev = previous as { statusId?: string | null } | null;
      let named = previous;
      if (prev && "statusId" in prev) {
        const statuses = await statusOptions(ownerId);
        named = { ...prev, status: statuses.find((x) => x.id === prev.statusId)?.name ?? null };
      }
      return { data: p ? projectOut(p) : { id: entityId }, previous: named };
    }
    case "task": {
      const x = await findTask(ownerId, entityId);
      return { data: x ? taskOut(x) : { id: entityId }, previous };
    }
    case "invoice": {
      const inv = await getInvoice(ownerId, entityId);
      return { data: inv ? invoiceOut(inv, origin) : { id: entityId }, previous };
    }
    case "payment": {
      const p = (await listPayments(ownerId)).find((x) => x.id === entityId);
      return { data: p ? paymentOut(p) : { id: entityId }, previous };
    }
    default:
      return { data: { id: entityId }, previous };
  }
}

/**
 * Freezes new events and queues one delivery per endpoint that wants them. Events are claimed for
 * five minutes in a short transaction, so no lock is held while their objects are read; if this
 * process dies part-way, the claim runs out and another run finishes them (deliveries are unique
 * per endpoint and event, so nothing is queued twice).
 */
async function fanOut() {
  const events = await db.transaction(async (tx) => {
    const picked = await tx
      .select()
      .from(ev)
      .where(
        and(isNull(ev.fannedOutAt), or(isNull(ev.claimedUntil), lt(ev.claimedUntil, sql`now(3)`))),
      )
      .orderBy(asc(ev.createdAt))
      .limit(50)
      .for("update", { skipLocked: true });
    if (picked.length) {
      await tx
        .update(ev)
        .set({ claimedUntil: sql`now(3) + interval 5 minute` })
        .where(
          inArray(
            ev.id,
            picked.map((x) => x.id),
          ),
        );
    }
    return picked;
  });
  if (!events.length) return 0;
  const owners = [...new Set(events.map((x) => x.ownerId))];
  const endpoints = await db
    .select({ id: e.id, ownerId: e.ownerId, events: e.events })
    .from(e)
    // Paused endpoints still queue: their events go out when they're resumed.
    .where(and(inArray(e.ownerId, owners), isNull(e.deletedAt)));
  for (const x of events) {
    const targets = endpoints.filter((p) => p.ownerId === x.ownerId && p.events.includes(x.type));
    const snap = targets.length
      ? await snapshot(x.ownerId, x.entityType, x.entityId, x.previous)
      : { data: null, previous: x.previous };
    await db.transaction(async (tx) => {
      if (targets.length) {
        await tx
          .insert(d)
          .values(
            targets.map((p) => ({
              ownerId: x.ownerId,
              endpointId: p.id,
              eventId: x.id,
              type: x.type,
            })),
          )
          .onDuplicateKeyUpdate(keepExisting);
      }
      await tx
        .update(ev)
        .set({ fannedOutAt: sql`now(3)`, data: snap.data, previous: snap.previous })
        .where(eq(ev.id, x.id));
    });
  }
  return events.length;
}

/** Sends deliveries that are due, each claimed first so two dispatchers never send one twice. */
async function deliverDue() {
  const claimed = await db.transaction(async (tx) => {
    // Only delivery rows are locked (endpoints are checked in a subquery, not joined).
    const live = tx
      .select({ id: e.id })
      .from(e)
      .where(and(eq(e.active, true), isNull(e.deletedAt)));
    const due = await tx
      .select()
      .from(d)
      .where(
        and(eq(d.status, "pending"), lt(d.nextAttemptAt, sql`now(3)`), inArray(d.endpointId, live)),
      )
      .orderBy(asc(d.nextAttemptAt))
      .limit(20)
      .for("update", { skipLocked: true });
    if (!due.length) return [];
    // A 5-minute lease: if this process dies mid-send, another tick picks it up again.
    await tx
      .update(d)
      .set({ attempts: sql`${d.attempts} + 1`, nextAttemptAt: sql`now(3) + interval 5 minute` })
      .where(
        inArray(
          d.id,
          due.map((x) => x.id),
        ),
      );
    return due.map((x) => ({ ...x, attempts: x.attempts + 1 }));
  });

  for (const delivery of claimed) {
    const [row] = await db
      .select({ endpoint: e, event: ev })
      .from(e)
      .innerJoin(ev, eq(ev.id, delivery.eventId!))
      .where(eq(e.id, delivery.endpointId));
    if (!row) continue;
    const res = await post(row.endpoint, eventBody(row.event), {
      "PixDesk-Event": row.event.type,
      "PixDesk-Event-Id": row.event.id,
      "PixDesk-Delivery": delivery.id,
    });
    const now = new Date();
    if (res.status !== null && isSuccess(res.status)) {
      await db
        .update(d)
        .set({ status: "delivered", deliveredAt: now, lastStatus: res.status, lastError: null })
        .where(eq(d.id, delivery.id));
      await db
        .update(e)
        .set({ failingSince: null, lastSuccessAt: now })
        .where(eq(e.id, row.endpoint.id));
      continue;
    }
    const retryAt = delivery.attempts < MAX_ATTEMPTS ? nextRetry(delivery.attempts, now) : null;
    await db
      .update(d)
      .set({
        status: retryAt ? "pending" : "failed",
        nextAttemptAt: retryAt ?? now,
        lastStatus: res.status,
        lastError: res.error,
      })
      .where(eq(d.id, delivery.id));
    await markFailing(row.endpoint.ownerId, row.endpoint.id, row.endpoint.name, now);
  }
  return claimed.length;
}

/** Starts the failure clock; after 24 hours of failures the endpoint is paused and you're told. */
async function markFailing(ownerId: string, id: string, name: string, now: Date) {
  await db
    .update(e)
    .set({ failingSince: sql`coalesce(${e.failingSince}, now(3))` })
    .where(eq(e.id, id));
  const [row] = await db
    .select({ failingSince: e.failingSince, active: e.active })
    .from(e)
    .where(eq(e.id, id));
  if (!row?.failingSince || !row.active) return;
  if (now.getTime() - row.failingSince.getTime() < PAUSE_AFTER_MS) return;
  await db.update(e).set({ active: false }).where(eq(e.id, id));
  await db
    .insert(s.notifications)
    .values({
      ownerId,
      type: "webhook_paused",
      title: fill(t.pausedTitle, { name }),
      body: t.pausedBody,
      link: "/settings/webhooks",
      dedupeKey: `webhook_paused:${id}:${row.failingSince.toISOString()}`,
    })
    .onDuplicateKeyUpdate(keepExisting);
}

/** task.overdue: once per task and due date, for tasks that went overdue in the last 7 days. */
export async function queueOverdueTasks(ownerId: string, now = new Date()) {
  const tk = s.tasks;
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const overdue = await db
    .select({ id: tk.id, dueAt: tk.dueAt })
    .from(tk)
    .where(
      and(live(tk, ownerId), ne(tk.status, "done"), lt(tk.dueAt, now), gte(tk.dueAt, weekAgo)),
    );
  if (!overdue.length) return;
  await db
    .insert(ev)
    .values(
      overdue.map((x) => ({
        ownerId,
        type: "task.overdue",
        entityType: "task",
        entityId: x.id,
        dedupeKey: `task.overdue:${x.id}:${x.dueAt!.toISOString()}`,
      })),
    )
    .onDuplicateKeyUpdate(keepExisting);
}

/** Events and deliveries are kept 30 days. */
async function prune() {
  const cutoff = sql`now(3) - interval 30 day`;
  await db.delete(d).where(lt(d.createdAt, cutoff));
  await db.delete(ev).where(and(lt(ev.createdAt, cutoff), sql`${ev.fannedOutAt} is not null`));
}

let running: Promise<void> | null = null;

/**
 * Moves the outbox along: fan out new events, send what's due. Safe to call from several places
 * at once (after each save, and from the scheduler); one run per process at a time.
 */
export function dispatchWebhooks(): Promise<void> {
  running ??= (async () => {
    try {
      while ((await fanOut()) === 50);
      while ((await deliverDue()) === 20);
    } catch (err) {
      console.error("[webhooks]", err);
    } finally {
      running = null;
    }
  })();
  return running;
}

export async function pruneWebhooks() {
  await prune().catch((err) => console.error("[webhooks] prune", err));
}
