import "server-only";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { changeSummary } from "@/lib/activity-summary";
import { stageLabel, type Stage } from "@/config/stages";
import { defaultTimezone } from "@/lib/countries";
import { findDuplicates, type DuplicateMatch } from "@/lib/duplicates";
import { fromLocalInput } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import type { Currency } from "@/lib/money";
import { parsePhone } from "@/lib/phone";
import { amountToMinor, normalizeUrl } from "@/lib/validation/common";
import { parseTags, type clientInput } from "@/lib/validation/client";
import type { z } from "zod";
import { db, live, logActivity, schema as s, UserError, type Tx } from "./core";

const c = s.clients;

/** Client fields the UI needs. Money is a string (bigint doesn't cross to the browser cleanly). */
export type ClientRow = {
  id: string;
  name: string;
  company: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
  phoneCountry: string | null;
  country: string | null;
  timezone: string | null;
  leadSourceId: string | null;
  leadSource: string | null;
  stage: Stage;
  lostReason: string | null;
  expectedMinor: string | null;
  expectedCurrency: Currency | null;
  nextFollowUpAt: Date | null;
  tags: string[];
  sortOrder: number;
  createdAt: Date;
  activeProjects: number;
};

const columns = {
  id: c.id,
  name: c.name,
  company: c.company,
  website: c.website,
  email: c.email,
  phone: c.phone,
  phoneCountry: c.phoneCountry,
  country: c.country,
  timezone: c.timezone,
  leadSourceId: c.leadSourceId,
  leadSource: s.leadSources.name,
  stage: c.stage,
  lostReason: c.lostReason,
  expectedValueMinor: c.expectedValueMinor,
  expectedCurrency: c.expectedCurrency,
  nextFollowUpAt: c.nextFollowUpAt,
  tags: c.tags,
  sortOrder: c.sortOrder,
  createdAt: c.createdAt,
};

type RawRow = {
  [K in keyof typeof columns]: (typeof columns)[K]["_"]["data"] | null;
};

function toRow(r: RawRow, activeProjects = 0): ClientRow {
  return {
    ...(r as Omit<ClientRow, "expectedMinor" | "activeProjects">),
    expectedMinor: r.expectedValueMinor === null ? null : String(r.expectedValueMinor),
    expectedCurrency: (r.expectedCurrency as Currency | null) ?? null,
    activeProjects,
  };
}

/** Counts of open (not closed-status) live projects per client. */
async function activeProjectCounts(ownerId: string, clientIds?: string[]) {
  const rows = await db
    .select({ clientId: s.projects.clientId, n: count() })
    .from(s.projects)
    .leftJoin(s.projectStatuses, eq(s.projectStatuses.id, s.projects.statusId))
    .where(
      and(
        live(s.projects, ownerId),
        sql`coalesce(${s.projectStatuses.isClosed}, false) = false`,
        clientIds ? inArray(s.projects.clientId, clientIds) : undefined,
      ),
    )
    .groupBy(s.projects.clientId);
  return new Map(rows.map((r) => [r.clientId, r.n]));
}

export async function listClients(ownerId: string): Promise<ClientRow[]> {
  const [rows, counts] = await Promise.all([
    db
      .select(columns)
      .from(c)
      .leftJoin(s.leadSources, eq(s.leadSources.id, c.leadSourceId))
      .where(live(c, ownerId))
      .orderBy(asc(c.sortOrder), desc(c.createdAt)),
    activeProjectCounts(ownerId),
  ]);
  return rows.map((r) => toRow(r as RawRow, counts.get(r.id) ?? 0));
}

export async function getClient(ownerId: string, id: string): Promise<ClientRow | null> {
  const [r] = await db
    .select(columns)
    .from(c)
    .leftJoin(s.leadSources, eq(s.leadSources.id, c.leadSourceId))
    .where(and(live(c, ownerId), eq(c.id, id)));
  if (!r) return null;
  const counts = await activeProjectCounts(ownerId, [id]);
  return toRow(r as RawRow, counts.get(id) ?? 0);
}

export async function leadSourceOptions(ownerId: string) {
  return db
    .select({ id: s.leadSources.id, name: s.leadSources.name })
    .from(s.leadSources)
    .where(and(live(s.leadSources, ownerId), eq(s.leadSources.active, true)))
    .orderBy(asc(s.leadSources.sortOrder));
}

/** Lightweight list for pickers (project form, filters). */
export async function clientOptions(ownerId: string) {
  return db
    .select({ id: c.id, name: c.name, company: c.company })
    .from(c)
    .where(live(c, ownerId))
    .orderBy(asc(c.name));
}

export type SaveClientResult =
  { saved: true; id: string } | { saved: false; duplicates: DuplicateMatch[] };

/** The row a client form input becomes (shared with CSV import). */
export function clientValues(v: z.output<typeof clientInput>) {
  const phone = v.phone ? parsePhone(v.phone, v.phonePick || v.country) : null;
  return {
    name: v.name,
    company: v.company || null,
    website: v.website ? normalizeUrl(v.website) : null,
    email: v.email ? v.email.toLowerCase() : null,
    phone: phone?.e164 ?? null,
    phoneCountry: phone ? (phone.country ?? (v.phonePick || null)) : null,
    country: v.country || null,
    timezone: v.timezone || defaultTimezone(v.country) || null,
    leadSourceId: v.leadSourceId || null,
    stage: v.stage,
    lostReason: v.stage === "lost" ? v.lostReason : null,
    expectedValueMinor: amountToMinor(v.expectedValue, v.expectedCurrency),
    expectedCurrency: v.expectedValue ? v.expectedCurrency : null,
    nextFollowUpAt: v.nextFollowUpAt ? fromLocalInput(v.nextFollowUpAt) : null,
    tags: parseTags(v.tags),
  };
}

export async function saveClient(
  ownerId: string,
  v: z.output<typeof clientInput>,
): Promise<SaveClientResult> {
  const values = clientValues(v);

  if (!v.confirmDuplicates) {
    const existing = await db
      .select({ id: c.id, name: c.name, company: c.company, email: c.email, phone: c.phone })
      .from(c)
      .where(live(c, ownerId));
    const duplicates = findDuplicates({ id: v.id, ...values }, existing);
    if (duplicates.length) return { saved: false, duplicates };
  }

  return db.transaction(async (tx) => {
    if (!v.id) {
      const [row] = await tx
        .insert(c)
        .values({ ownerId, ...values })
        .returning({ id: c.id });
      if (!row) throw new Error("insert failed");
      await logActivity(tx, ownerId, {
        entityType: "client",
        entityId: row.id,
        action: "created",
        summary: `${values.name}: ${messages.activity.created}`,
      });
      return { saved: true as const, id: row.id };
    }

    const [before] = await tx
      .select()
      .from(c)
      .where(and(live(c, ownerId), eq(c.id, v.id)));
    if (!before) throw new UserError(messages.trash.notFound);
    await tx.update(c).set(values).where(eq(c.id, v.id));
    await logClientChanges(tx, ownerId, v.id, before, values);
    return { saved: true as const, id: v.id };
  });
}

async function logClientChanges(
  tx: Tx,
  ownerId: string,
  id: string,
  before: typeof c.$inferSelect,
  after: Partial<typeof c.$inferInsert>,
) {
  const name = after.name ?? before.name;
  if (after.stage && after.stage !== before.stage) {
    await logActivity(tx, ownerId, {
      entityType: "client",
      entityId: id,
      action: "stage_changed",
      field: "stage",
      before: before.stage,
      after: after.stage,
      summary: changeSummary(
        name,
        stageLabel(before.stage),
        stageLabel(after.stage),
        after.stage === "lost" ? (after.lostReason ?? undefined) : undefined,
      ),
    });
  }
  const fields = Object.keys(after).filter(
    (key) =>
      key !== "stage" &&
      key !== "lostReason" &&
      comparable(before[key as keyof typeof before]) !==
        comparable(after[key as keyof typeof after]),
  );
  if (fields.length) {
    const pick = (o: Record<string, unknown>) =>
      Object.fromEntries(fields.map((f) => [f, jsonSafe(o[f])]));
    await logActivity(tx, ownerId, {
      entityType: "client",
      entityId: id,
      action: "updated",
      field: fields.join(","),
      before: pick(before),
      after: pick(after),
      summary: `${name}: ${fill(messages.activity.updatedFields, { fields: fields.map(fieldLabel).join(", ") })}`,
    });
  }
}

/** Value as a string for change detection: dates by instant, bigints by digits, null = "". */
export function comparable(x: unknown): string {
  if (x === null || x === undefined || x === "") return "";
  if (x instanceof Date) return String(x.getTime());
  if (typeof x === "bigint") return x.toString();
  if (typeof x === "object") return JSON.stringify(x);
  return String(x);
}

export function jsonSafe(x: unknown): unknown {
  if (typeof x === "bigint") return x.toString();
  if (x instanceof Date) return x.toISOString();
  return x ?? null;
}

function fieldLabel(key: string): string {
  return (messages.clients.fields as Record<string, string>)[key] ?? key;
}

/** Drag on the pipeline: set stage (with reason for Lost) and the column's new order. */
export async function moveClient(
  ownerId: string,
  v: { id: string; stage: Stage; lostReason: string; orderedIds: string[] },
) {
  if (v.stage === "lost" && !v.lostReason) throw new UserError(messages.clients.lostReasonRequired);
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(c)
      .where(and(live(c, ownerId), eq(c.id, v.id)));
    if (!before) throw new UserError(messages.trash.notFound);
    const after = {
      stage: v.stage,
      lostReason: v.stage === "lost" ? v.lostReason : null,
    };
    if (before.stage !== v.stage) {
      await tx.update(c).set(after).where(eq(c.id, v.id));
      await logClientChanges(tx, ownerId, v.id, before, after);
    }
    // One statement: sort_order = position in the column.
    if (v.orderedIds.length) {
      await tx.execute(sql`
        update ${c} set sort_order = o.pos
        from unnest(ARRAY[${sql.join(
          v.orderedIds.map((id) => sql`${id}`),
          sql`,`,
        )}]::uuid[])
          with ordinality as o(id, pos)
        where ${c.id} = o.id and ${c.ownerId} = ${ownerId} and ${c.deletedAt} is null`);
    }
  });
}

export async function bulkSetStage(
  ownerId: string,
  v: { ids: string[]; stage: Stage; lostReason: string },
) {
  if (v.stage === "lost" && !v.lostReason) throw new UserError(messages.clients.lostReasonRequired);
  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(c)
      .where(and(live(c, ownerId), inArray(c.id, v.ids)));
    const after = { stage: v.stage, lostReason: v.stage === "lost" ? v.lostReason : null };
    for (const before of rows) {
      if (before.stage === v.stage) continue;
      await tx.update(c).set(after).where(eq(c.id, before.id));
      await logClientChanges(tx, ownerId, before.id, before, after);
    }
  });
}

/** Sets or clears the next follow-up (client page date picker, "done" on My Day). */
export async function setFollowUp(ownerId: string, id: string, at: Date | null) {
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(c)
      .where(and(live(c, ownerId), eq(c.id, id)));
    if (!before) throw new UserError(messages.trash.notFound);
    await tx.update(c).set({ nextFollowUpAt: at }).where(eq(c.id, id));
    await logClientChanges(tx, ownerId, id, before, { nextFollowUpAt: at });
  });
}
