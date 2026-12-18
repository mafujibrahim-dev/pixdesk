import "server-only";
import { and, asc, eq, lte } from "drizzle-orm";
import type { z } from "zod";
import { addDays } from "@/lib/date-range";
import { messages } from "@/lib/i18n";
import { formatMoney, minorToInput, parseToMinor, type Currency } from "@/lib/money";
import { dueRuns, firstOnOrAfter } from "@/lib/recurring";
import { todayKey } from "@/lib/time";
import type { retainerInput } from "@/lib/validation/money";
import { db, live, logActivity, notificationsStale, schema as s, UserError, type Tx } from "./core";
import { saveInvoice } from "./invoices";
import { getBusiness } from "./money-settings";

const r = s.retainers;
const t = messages.retainers;

export type RetainerRow = {
  id: string;
  clientId: string;
  clientName: string;
  projectId: string | null;
  projectTitle: string | null;
  description: string;
  amount: string;
  currency: Currency;
  dayOfMonth: number;
  nextOn: string;
  active: boolean;
  paymentProfileId: string | null;
};

export async function listRetainers(ownerId: string): Promise<RetainerRow[]> {
  const rows = await db
    .select({
      id: r.id,
      clientId: r.clientId,
      clientName: s.clients.name,
      projectId: r.projectId,
      projectTitle: s.projects.title,
      description: r.description,
      amount: r.amountMinor,
      currency: r.currency,
      dayOfMonth: r.dayOfMonth,
      nextOn: r.nextOn,
      active: r.active,
      paymentProfileId: r.paymentProfileId,
    })
    .from(r)
    .innerJoin(s.clients, eq(s.clients.id, r.clientId))
    .leftJoin(s.projects, eq(s.projects.id, r.projectId))
    .where(live(r, ownerId))
    .orderBy(asc(r.nextOn), asc(s.clients.name));
  return rows.map((x) => ({ ...x, amount: x.amount.toString(), currency: x.currency as Currency }));
}

async function checkRefs(tx: Tx, ownerId: string, v: z.output<typeof retainerInput>) {
  const [client] = await tx
    .select({ name: s.clients.name })
    .from(s.clients)
    .where(and(live(s.clients, ownerId), eq(s.clients.id, v.clientId)));
  if (!client) throw new UserError(messages.trash.notFound);
  if (v.projectId) {
    const [p] = await tx
      .select({ clientId: s.projects.clientId })
      .from(s.projects)
      .where(and(live(s.projects, ownerId), eq(s.projects.id, v.projectId)));
    if (!p) throw new UserError(messages.trash.notFound);
    if (p.clientId !== v.clientId) throw new UserError(messages.payments.projectOtherClient);
  }
  if (v.paymentProfileId) {
    const [p] = await tx
      .select({ id: s.paymentProfiles.id })
      .from(s.paymentProfiles)
      .where(and(live(s.paymentProfiles, ownerId), eq(s.paymentProfiles.id, v.paymentProfileId)));
    if (!p) throw new UserError(messages.trash.notFound);
  }
  return client.name;
}

export async function saveRetainer(ownerId: string, v: z.output<typeof retainerInput>) {
  const amount = parseToMinor(v.amount, v.currency);
  const values = {
    clientId: v.clientId,
    projectId: v.projectId || null,
    description: v.description,
    amountMinor: amount,
    currency: v.currency,
    dayOfMonth: v.dayOfMonth,
    nextOn: firstOnOrAfter(v.startOn, v.dayOfMonth),
    active: v.active,
    paymentProfileId: v.paymentProfileId || null,
  };
  return db.transaction(async (tx) => {
    const clientName = await checkRefs(tx, ownerId, v);
    // A retainer due today gets its draft on the next page load, not after the sync throttle.
    await notificationsStale(tx, ownerId);
    const label = `${v.description} · ${clientName}`;
    if (!v.id) {
      const [row] = await tx
        .insert(r)
        .values({ ownerId, ...values })
        .returning({ id: r.id });
      if (!row) throw new Error("insert failed");
      await logActivity(tx, ownerId, {
        entityType: "retainer",
        entityId: row.id,
        action: "created",
        summary: `${messages.activity.kinds.retainer} ${label}: ${formatMoney(amount, v.currency)}`,
      });
      return row.id;
    }
    const [before] = await tx
      .select({ amount: r.amountMinor, currency: r.currency })
      .from(r)
      .where(and(live(r, ownerId), eq(r.id, v.id)));
    if (!before) throw new UserError(messages.trash.notFound);
    await tx.update(r).set(values).where(eq(r.id, v.id));
    await logActivity(tx, ownerId, {
      entityType: "retainer",
      entityId: v.id,
      action: "updated",
      summary: `${messages.activity.kinds.retainer} ${label}: ${formatMoney(
        before.amount,
        before.currency as Currency,
      )} → ${formatMoney(amount, v.currency)}`,
    });
    return v.id;
  });
}

export async function setRetainerActive(ownerId: string, id: string, active: boolean) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ description: r.description, active: r.active, day: r.dayOfMonth })
      .from(r)
      .where(and(live(r, ownerId), eq(r.id, id)));
    if (!row) throw new UserError(messages.trash.notFound);
    if (row.active === active) return;
    await notificationsStale(tx, ownerId);
    // Resuming never back-fills the paused months: the next draft is the next day of month.
    await tx
      .update(r)
      .set({ active, ...(active ? { nextOn: firstOnOrAfter(todayKey(), row.day) } : {}) })
      .where(eq(r.id, id));
    await logActivity(tx, ownerId, {
      entityType: "retainer",
      entityId: id,
      action: "updated",
      summary: `${messages.activity.kinds.retainer} ${row.description}: ${
        active ? t.paused : t.active
      } → ${active ? t.active : t.paused}`,
    });
  });
}

/** Retainer values for the form. */
export function retainerToInput(row: RetainerRow) {
  return {
    id: row.id,
    clientId: row.clientId,
    projectId: row.projectId ?? "",
    description: row.description,
    amount: minorToInput(BigInt(row.amount), row.currency),
    currency: row.currency,
    dayOfMonth: row.dayOfMonth,
    startOn: row.nextOn,
    paymentProfileId: row.paymentProfileId ?? "",
    active: row.active,
  };
}

export type RetainerDraft = { invoiceId: string; number: string; clientName: string; on: string };

/**
 * Creates the draft invoices that are due (catching up on missed months). Runs on page load with
 * the reminder sync. Each retainer is "claimed" first by moving next_on with a compare-and-set,
 * so two runs at once never create the same invoice twice.
 */
export async function runRetainers(ownerId: string, today: string): Promise<RetainerDraft[]> {
  const due = await db
    .select({
      id: r.id,
      clientId: r.clientId,
      clientName: s.clients.name,
      projectId: r.projectId,
      description: r.description,
      amount: r.amountMinor,
      currency: r.currency,
      day: r.dayOfMonth,
      nextOn: r.nextOn,
      paymentProfileId: r.paymentProfileId,
      isDemo: r.isDemo,
    })
    .from(r)
    .innerJoin(s.clients, eq(s.clients.id, r.clientId))
    .where(and(live(r, ownerId), eq(r.active, true), lte(r.nextOn, today)));
  if (!due.length) return [];

  const business = await getBusiness(ownerId);
  const drafts: RetainerDraft[] = [];
  for (const ret of due) {
    const plan = dueRuns(ret.nextOn, ret.day, today);
    const [claimed] = await db
      .update(r)
      .set({ nextOn: plan.nextOn })
      .where(and(eq(r.id, ret.id), eq(r.nextOn, ret.nextOn)))
      .returning({ id: r.id });
    if (!claimed) continue; // another run got there first

    for (const on of plan.runs) {
      try {
        const invoiceId = await saveInvoice(
          ownerId,
          {
            clientId: ret.clientId,
            currency: ret.currency as Currency,
            issueDate: on,
            dueDate: addDays(on, business.invoiceDueDays),
            taxLabel: "",
            taxPercent: "",
            paymentProfileId: ret.paymentProfileId ?? business.defaultPaymentProfileId ?? "",
            notes: "",
            rateToBdt: "",
            rateToReporting: "",
            rateManual: false,
            items: [
              {
                id: "",
                projectId: ret.projectId ?? "",
                description: ret.description,
                qty: "1",
                unit: minorToInput(ret.amount, ret.currency as Currency),
              },
            ],
          },
          { retainerId: ret.id, isDemo: ret.isDemo },
        );
        const [inv] = await db
          .select({ number: s.invoices.number })
          .from(s.invoices)
          .where(eq(s.invoices.id, invoiceId));
        drafts.push({ invoiceId, number: inv?.number ?? "", clientName: ret.clientName, on });
      } catch (err) {
        // e.g. no exchange rate for that day: put next_on back to this run so it's retried later.
        console.error("retainer run failed", ret.id, on, err);
        await db
          .update(r)
          .set({ nextOn: on })
          .where(and(eq(r.id, ret.id), eq(r.nextOn, plan.nextOn)));
        break;
      }
    }
  }
  return drafts;
}
