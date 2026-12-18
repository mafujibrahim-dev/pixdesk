import "server-only";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { z } from "zod";
import { fill, messages } from "@/lib/i18n";
import { formatMoney, parseToMinor, type Currency } from "@/lib/money";
import { revisionSlots, revisionStatus } from "@/lib/revisions";
import type { billRevisionInput, revisionInput } from "@/lib/validation/project";
import { db, live, logActivity, schema as s, UserError } from "./core";
import { addToDraft } from "./invoices";

const r = s.revisions;
const t = messages.revisions;

export type RevisionRow = {
  id: string;
  requestedOn: string;
  description: string;
  countsAgainstIncluded: boolean;
  n: number | null;
  extra: boolean;
  billed: { invoiceId: string; number: string } | null;
};

/** A project's revisions, oldest first, numbered, with what's billed. */
export async function listRevisions(ownerId: string, projectId: string, included: number) {
  const rows = await db
    .select({
      id: r.id,
      requestedOn: r.requestedOn,
      description: r.description,
      countsAgainstIncluded: r.countsAgainstIncluded,
      createdAt: r.createdAt,
      invoiceId: s.invoices.id,
      invoiceNumber: s.invoices.number,
    })
    .from(r)
    .leftJoin(s.invoiceItems, eq(s.invoiceItems.id, r.invoiceItemId))
    .leftJoin(s.invoices, eq(s.invoices.id, s.invoiceItems.invoiceId))
    .where(and(live(r, ownerId), eq(r.projectId, projectId)))
    .orderBy(asc(r.requestedOn), asc(r.createdAt));
  const slots = new Map(
    revisionSlots(
      rows.map((x) => ({ ...x, createdAt: x.createdAt.toISOString() })),
      included,
    ).map((x) => [x.id, x]),
  );
  const list: RevisionRow[] = rows.map((x) => ({
    id: x.id,
    requestedOn: x.requestedOn,
    description: x.description,
    countsAgainstIncluded: x.countsAgainstIncluded,
    n: slots.get(x.id)?.n ?? null,
    extra: slots.get(x.id)?.extra ?? false,
    billed:
      x.invoiceId && x.invoiceNumber ? { invoiceId: x.invoiceId, number: x.invoiceNumber } : null,
  }));
  const used = list.filter((x) => x.countsAgainstIncluded).length;
  return { list, status: revisionStatus(used, included) };
}

async function projectFor(ownerId: string, projectId: string) {
  const [p] = await db
    .select({
      id: s.projects.id,
      title: s.projects.title,
      clientId: s.projects.clientId,
      currency: s.projects.currency,
      included: s.projects.revisionsIncluded,
      price: s.projects.extraRevisionPriceMinor,
    })
    .from(s.projects)
    .where(and(live(s.projects, ownerId), eq(s.projects.id, projectId)));
  if (!p) throw new UserError(messages.trash.notFound);
  return p;
}

export async function saveRevision(ownerId: string, v: z.output<typeof revisionInput>) {
  const project = await projectFor(ownerId, v.projectId);
  return db.transaction(async (tx) => {
    if (v.id) {
      const [before] = await tx
        .select({ description: r.description, projectId: r.projectId })
        .from(r)
        .where(and(live(r, ownerId), eq(r.id, v.id)));
      if (!before || before.projectId !== v.projectId) throw new UserError(messages.trash.notFound);
      await tx
        .update(r)
        .set({
          requestedOn: v.requestedOn,
          description: v.description,
          countsAgainstIncluded: v.countsAgainstIncluded,
        })
        .where(eq(r.id, v.id));
      await logActivity(tx, ownerId, {
        entityType: "revision",
        entityId: v.id,
        action: "updated",
        summary: `${messages.activity.kinds.revision}: ${before.description.slice(0, 40)} → ${v.description.slice(0, 40)}`,
      });
      return v.id;
    }
    const [row] = await tx
      .insert(r)
      .values({
        ownerId,
        projectId: v.projectId,
        requestedOn: v.requestedOn,
        description: v.description,
        countsAgainstIncluded: v.countsAgainstIncluded,
      })
      .returning({ id: r.id });
    await logActivity(tx, ownerId, {
      entityType: "revision",
      entityId: row!.id,
      action: "created",
      after: { projectId: v.projectId },
      summary: `${project.title}: ${messages.activity.kinds.revision} — ${v.description.slice(0, 60)}`,
    });
    return row!.id;
  });
}

/**
 * Bills one extra revision: a line on the client's draft invoice in the project currency (or a
 * new draft). The revision is linked to the line in the same transaction, only if it isn't
 * already, so it is billed exactly once.
 */
export async function billRevision(ownerId: string, v: z.output<typeof billRevisionInput>) {
  const [rev] = await db
    .select({
      id: r.id,
      projectId: r.projectId,
      description: r.description,
      invoiceItemId: r.invoiceItemId,
    })
    .from(r)
    .where(and(live(r, ownerId), eq(r.id, v.id)));
  if (!rev) throw new UserError(messages.trash.notFound);
  if (rev.invoiceItemId) throw new UserError(t.alreadyBilled);
  const project = await projectFor(ownerId, rev.projectId);
  const currency = project.currency as Currency;

  const { list } = await listRevisions(ownerId, rev.projectId, project.included);
  const slot = list.find((x) => x.id === rev.id);
  if (!slot?.extra) throw new UserError(t.notExtra);

  let price = project.price;
  if (v.price) {
    try {
      price = parseToMinor(v.price, currency);
    } catch {
      price = null;
    }
  }
  if (!price || price <= 0n) throw new UserError(t.priceRequired);

  const res = await addToDraft(
    ownerId,
    {
      clientId: project.clientId,
      currency,
      lines: [
        {
          projectId: project.id,
          description: fill(t.lineDescription, {
            project: project.title,
            n: slot.n ?? 0,
            what: rev.description,
          }).slice(0, 300),
          qtyMilli: 1000,
          unitMinor: price,
        },
      ],
    },
    async (tx, [itemId]) => {
      const done = await tx
        .update(r)
        .set({ invoiceItemId: itemId! })
        .where(and(live(r, ownerId), eq(r.id, rev.id), isNull(r.invoiceItemId)))
        .returning({ id: r.id });
      if (done.length !== 1) throw new UserError(t.alreadyBilled);
      // First billing sets the project's price, so the next one doesn't ask.
      if (!project.price) {
        await tx
          .update(s.projects)
          .set({ extraRevisionPriceMinor: price })
          .where(eq(s.projects.id, project.id));
        await logActivity(tx, ownerId, {
          entityType: "project",
          entityId: project.id,
          action: "updated",
          summary: `${project.title}: ${t.priceLabel} — → ${formatMoney(price, currency)}`,
        });
      }
    },
  );
  return res;
}
