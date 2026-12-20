import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { addDays } from "@/lib/date-range";
import { formatPercentBp, formatRate, parsePercentBp, parseRate, settle } from "@/lib/fx";
import { fill, messages } from "@/lib/i18n";
import { formatQty, invoiceNumber, invoiceTotals, lineAmount, parseQty } from "@/lib/invoice";
import { formatMoney, minorToInput, parseToMinor, type Currency } from "@/lib/money";
import { todayKey } from "@/lib/time";
import type { invoiceInput, InvoiceInput } from "@/lib/validation/money";
import { db, live, logActivity, notificationsStale, schema as s, UserError, type Tx } from "./core";
import { getRate, reportingCurrency } from "./fx";
import { getBusiness, type BusinessSettings } from "./money-settings";
import { refreshInvoice } from "./money-status";

const i = s.invoices;
const t = messages.invoices;

export type InvoiceStatus = (typeof s.invoiceStatus.enumValues)[number];

/** Live payments per invoice, in the invoice's own currency. */
function paidSubquery(ownerId: string) {
  const p = s.payments;
  return db
    .select({
      invoiceId: p.invoiceId,
      currency: p.currency,
      sum: sql<string>`sum(${p.grossMinor})`.as("paid_sum"),
    })
    .from(p)
    .where(live(p, ownerId))
    .groupBy(p.invoiceId, p.currency)
    .as("paid");
}

export type InvoiceRow = {
  id: string;
  number: string;
  clientId: string;
  clientName: string;
  status: InvoiceStatus;
  issueDate: string;
  dueDate: string;
  currency: Currency;
  total: string;
  paid: string;
  totalBdt: string;
};

export async function listInvoices(
  ownerId: string,
  f: { clientId?: string } = {},
): Promise<InvoiceRow[]> {
  const paid = paidSubquery(ownerId);
  const rows = await db
    .select({
      id: i.id,
      number: i.number,
      clientId: i.clientId,
      clientName: s.clients.name,
      status: i.status,
      issueDate: i.issueDate,
      dueDate: i.dueDate,
      currency: i.currency,
      total: i.totalMinor,
      totalBdt: i.totalBdtMinor,
      paid: paid.sum,
    })
    .from(i)
    .innerJoin(s.clients, eq(s.clients.id, i.clientId))
    .leftJoin(paid, and(eq(paid.invoiceId, i.id), eq(paid.currency, i.currency)))
    .where(and(live(i, ownerId), f.clientId ? eq(i.clientId, f.clientId) : undefined))
    .orderBy(desc(i.issueDate), desc(i.number));
  return rows.map((r) => ({
    ...r,
    currency: r.currency as Currency,
    total: r.total.toString(),
    totalBdt: r.totalBdt.toString(),
    paid: r.paid ?? "0",
  }));
}

export type InvoiceDetail = {
  id: string;
  number: string;
  status: InvoiceStatus;
  issueDate: string;
  dueDate: string;
  currency: Currency;
  taxLabel: string | null;
  taxBp: number;
  subtotal: string;
  tax: string;
  total: string;
  totalBdt: string;
  rateToBdt: string;
  rateToReporting: string;
  reportingCurrency: Currency;
  rateManual: boolean;
  notes: string | null;
  sentAt: Date | null;
  retainerId: string | null;
  client: {
    id: string;
    name: string;
    company: string | null;
    email: string | null;
    country: string | null;
  };
  items: {
    id: string;
    projectId: string | null;
    projectTitle: string | null;
    description: string;
    qtyMilli: number;
    unit: string;
    amount: string;
  }[];
  paymentProfile: { id: string; name: string; instructions: string } | null;
  payments: {
    id: string;
    receivedOn: string;
    gross: string;
    netBdt: string;
    method: string | null;
  }[];
  paid: string;
  business: BusinessSettings;
};

export async function getInvoice(ownerId: string, id: string): Promise<InvoiceDetail | null> {
  const [row] = await db
    .select({
      inv: i,
      client: {
        id: s.clients.id,
        name: s.clients.name,
        company: s.clients.company,
        email: s.clients.email,
        country: s.clients.country,
      },
      profile: {
        id: s.paymentProfiles.id,
        name: s.paymentProfiles.name,
        instructions: s.paymentProfiles.instructions,
      },
    })
    .from(i)
    .innerJoin(s.clients, eq(s.clients.id, i.clientId))
    .leftJoin(s.paymentProfiles, eq(s.paymentProfiles.id, i.paymentProfileId))
    .where(and(live(i, ownerId), eq(i.id, id)));
  if (!row) return null;
  const inv = row.inv;

  const [items, payments, business] = await Promise.all([
    db
      .select({
        id: s.invoiceItems.id,
        projectId: s.invoiceItems.projectId,
        projectTitle: s.projects.title,
        description: s.invoiceItems.description,
        qtyMilli: s.invoiceItems.qtyMilli,
        unit: s.invoiceItems.unitMinor,
        amount: s.invoiceItems.amountMinor,
      })
      .from(s.invoiceItems)
      .leftJoin(s.projects, eq(s.projects.id, s.invoiceItems.projectId))
      .where(and(live(s.invoiceItems, ownerId), eq(s.invoiceItems.invoiceId, id)))
      .orderBy(asc(s.invoiceItems.sortOrder)),
    db
      .select({
        id: s.payments.id,
        receivedOn: s.payments.receivedOn,
        gross: s.payments.grossMinor,
        netBdt: s.payments.netBdtMinor,
        method: s.payments.method,
        currency: s.payments.currency,
      })
      .from(s.payments)
      .where(and(live(s.payments, ownerId), eq(s.payments.invoiceId, id)))
      .orderBy(asc(s.payments.receivedOn)),
    getBusiness(ownerId),
  ]);

  const paid = payments
    .filter((p) => p.currency === inv.currency)
    .reduce((sum, p) => sum + p.gross, 0n);

  return {
    id: inv.id,
    number: inv.number,
    status: inv.status,
    issueDate: inv.issueDate,
    dueDate: inv.dueDate,
    currency: inv.currency as Currency,
    taxLabel: inv.taxLabel,
    taxBp: inv.taxBp,
    subtotal: inv.subtotalMinor.toString(),
    tax: inv.taxMinor.toString(),
    total: inv.totalMinor.toString(),
    totalBdt: inv.totalBdtMinor.toString(),
    rateToBdt: formatRate(parseRate(inv.rateToBdt)),
    rateToReporting: formatRate(parseRate(inv.rateToReporting)),
    reportingCurrency: inv.reportingCurrency as Currency,
    rateManual: inv.rateManual,
    notes: inv.notes,
    sentAt: inv.sentAt,
    retainerId: inv.retainerId,
    client: row.client,
    items: items.map((x) => ({ ...x, unit: x.unit.toString(), amount: x.amount.toString() })),
    paymentProfile: row.profile?.id ? (row.profile as InvoiceDetail["paymentProfile"]) : null,
    payments: payments.map((p) => ({
      id: p.id,
      receivedOn: p.receivedOn,
      gross: p.gross.toString(),
      netBdt: p.netBdt.toString(),
      method: p.method,
    })),
    paid: paid.toString(),
    business,
  };
}

export type InvoiceFormOptions = {
  clients: { id: string; name: string }[];
  projects: {
    id: string;
    title: string;
    clientId: string;
    currency: Currency;
    value: string | null;
  }[];
  profiles: { id: string; name: string }[];
  dueDays: number;
  defaultProfileId: string;
  reportingCurrency: Currency;
};

export async function invoiceFormOptions(ownerId: string): Promise<InvoiceFormOptions> {
  const [clients, projects, profiles, business] = await Promise.all([
    db
      .select({ id: s.clients.id, name: s.clients.name })
      .from(s.clients)
      .where(live(s.clients, ownerId))
      .orderBy(asc(s.clients.name)),
    db
      .select({
        id: s.projects.id,
        title: s.projects.title,
        clientId: s.projects.clientId,
        currency: s.projects.currency,
        value: s.projects.valueMinor,
      })
      .from(s.projects)
      .where(live(s.projects, ownerId))
      .orderBy(asc(s.projects.title)),
    db
      .select({ id: s.paymentProfiles.id, name: s.paymentProfiles.name })
      .from(s.paymentProfiles)
      .where(and(live(s.paymentProfiles, ownerId), eq(s.paymentProfiles.active, true)))
      .orderBy(asc(s.paymentProfiles.sortOrder), asc(s.paymentProfiles.name)),
    getBusiness(ownerId),
  ]);
  return {
    clients,
    projects: projects.map((p) => ({
      ...p,
      currency: p.currency as Currency,
      value: p.value === null ? null : p.value.toString(),
    })),
    profiles,
    dueDays: business.invoiceDueDays,
    defaultProfileId: business.defaultPaymentProfileId,
    reportingCurrency: business.reportingCurrency as Currency,
  };
}

/**
 * Next number for the year. The upsert locks the counter row until the transaction ends, so two
 * saves never share a number; the read after it sees this transaction's own increment.
 */
async function nextNumber(tx: Tx, ownerId: string, year: number) {
  const [settings] = await tx
    .select({ prefix: s.settings.invoicePrefix })
    .from(s.settings)
    .where(eq(s.settings.ownerId, ownerId));
  const c = s.invoiceCounters;
  await tx
    .insert(c)
    .values({ ownerId, year, last: 1 })
    .onDuplicateKeyUpdate({ set: { last: sql`${c.last} + 1` } });
  const [row] = await tx
    .select({ last: c.last })
    .from(c)
    .where(and(eq(c.ownerId, ownerId), eq(c.year, year)));
  if (!row) throw new Error("invoice counter failed");
  return invoiceNumber(settings?.prefix ?? "PIX", year, row.last);
}

/**
 * Demo invoices (from a demo retainer) are numbered DEMO-YYYY-NNN and never touch the real
 * counter, so removing demo data leaves no gap in your real numbering.
 */
async function nextDemoNumber(tx: Tx, ownerId: string, year: number) {
  const [last] = await tx
    .select({ number: i.number })
    .from(i)
    .where(and(eq(i.ownerId, ownerId), sql`${i.number} like ${`DEMO-${year}-%`}`))
    .orderBy(desc(sql`length(${i.number})`), desc(i.number))
    .limit(1);
  const n = last ? Number(last.number.split("-").pop()) || 0 : 0;
  return invoiceNumber("DEMO", year, n + 1);
}

async function checkRefs(tx: Tx, ownerId: string, v: z.output<typeof invoiceInput>) {
  const [client] = await tx
    .select({ id: s.clients.id })
    .from(s.clients)
    .where(and(live(s.clients, ownerId), eq(s.clients.id, v.clientId)));
  if (!client) throw new UserError(messages.trash.notFound);
  const projectIds = [...new Set(v.items.map((x) => x.projectId).filter(Boolean))];
  if (projectIds.length) {
    const rows = await tx
      .select({ id: s.projects.id, clientId: s.projects.clientId })
      .from(s.projects)
      .where(and(live(s.projects, ownerId), inArray(s.projects.id, projectIds)));
    if (rows.length !== projectIds.length) throw new UserError(messages.trash.notFound);
    if (rows.some((r) => r.clientId !== v.clientId)) {
      throw new UserError(messages.payments.projectOtherClient);
    }
  }
  if (v.paymentProfileId) {
    const [p] = await tx
      .select({ id: s.paymentProfiles.id })
      .from(s.paymentProfiles)
      .where(and(live(s.paymentProfiles, ownerId), eq(s.paymentProfiles.id, v.paymentProfileId)));
    if (!p) throw new UserError(messages.trash.notFound);
  }
}

/** Creates a draft, or updates one. Sent invoices are locked: void and copy instead. */
type SaveOpts = { retainerId?: string; isDemo?: boolean };

export async function saveInvoice(
  ownerId: string,
  v: z.output<typeof invoiceInput>,
  opts: SaveOpts = {},
) {
  const prepared = await prepareInvoice(ownerId, v);
  return db.transaction(
    async (tx) => (await writeInvoice(tx, ownerId, v, prepared, opts)).invoiceId,
  );
}

/** Lines, totals and the rate snapshot (fetches rates, so it runs before the transaction). */
async function prepareInvoice(ownerId: string, v: z.output<typeof invoiceInput>) {
  const currency = v.currency;
  const reporting = await reportingCurrency(ownerId);
  const lines = v.items.map((x, n) => {
    const qtyMilli = parseQty(x.qty);
    const unitMinor = parseToMinor(x.unit, currency);
    return {
      projectId: x.projectId || null,
      description: x.description,
      qtyMilli,
      unitMinor,
      amountMinor: lineAmount(qtyMilli, unitMinor),
      sortOrder: n,
    };
  });
  const taxBp = parsePercentBp(v.taxPercent || "0");
  const totals = invoiceTotals(lines, taxBp);

  const bdtRate = v.rateToBdt || (await getRate(ownerId, v.issueDate, currency, "BDT"))?.rate;
  const repRate =
    v.rateToReporting || (await getRate(ownerId, v.issueDate, currency, reporting))?.rate;
  if (!bdtRate || !repRate) throw new UserError(messages.payments.rateUnavailable);
  // Same conversion as payments: the total is "gross" with no fees.
  const conv = settle({
    gross: totals.total,
    platformFee: 0n,
    withdrawalFee: 0n,
    currency,
    rateToBdt: parseRate(bdtRate),
    reportingCurrency: reporting,
    rateToReporting: parseRate(repRate),
  });

  const values = {
    clientId: v.clientId,
    currency,
    issueDate: v.issueDate,
    dueDate: v.dueDate,
    taxLabel: taxBp > 0 ? v.taxLabel || messages.invoices.taxDefault : null,
    taxBp,
    subtotalMinor: totals.subtotal,
    taxMinor: totals.tax,
    totalMinor: totals.total,
    rateToBdt: currency === "BDT" ? "1" : bdtRate,
    reportingCurrency: reporting,
    rateToReporting: currency === reporting ? "1" : repRate,
    rateManual: currency !== "BDT" && v.rateManual,
    totalBdtMinor: conv.grossBdt,
    totalReportingMinor: conv.grossReporting,
    paymentProfileId: v.paymentProfileId || null,
    notes: v.notes || null,
  };
  return { lines, totals, values, currency };
}
type Prepared = Awaited<ReturnType<typeof prepareInvoice>>;

/**
 * Writes an invoice inside `tx`. Editing keeps lines that still have their id (so billed time and
 * revisions stay linked), adds new ones and removes the rest, freeing whatever was billed on them.
 * Returns the invoice id and the line ids, in the order of `v.items`.
 */
async function writeInvoice(
  tx: Tx,
  ownerId: string,
  v: z.output<typeof invoiceInput>,
  { lines, totals, values, currency }: Prepared,
  opts: SaveOpts,
): Promise<{ invoiceId: string; itemIds: string[] }> {
  {
    await checkRefs(tx, ownerId, v);
    let id = v.id;
    if (!id) {
      const year = Number(v.issueDate.slice(0, 4));
      const number = opts.isDemo
        ? await nextDemoNumber(tx, ownerId, year)
        : await nextNumber(tx, ownerId, year);
      const [row] = await tx
        .insert(i)
        .values({
          ownerId,
          number,
          status: "draft",
          retainerId: opts.retainerId ?? null,
          isDemo: opts.isDemo ?? false,
          ...values,
        })
        .$returningId();
      if (!row) throw new Error("insert failed");
      id = row.id;
      await logActivity(tx, ownerId, {
        entityType: "invoice",
        entityId: id,
        action: "created",
        summary: `${messages.activity.kinds.invoice} ${number}: ${fill(t.createdSummary, {
          total: formatMoney(totals.total, currency),
        })}`,
      });
    } else {
      const [before] = await tx
        .select({ status: i.status, number: i.number, total: i.totalMinor, currency: i.currency })
        .from(i)
        .where(and(live(i, ownerId), eq(i.id, id)));
      if (!before) throw new UserError(messages.trash.notFound);
      if (before.status !== "draft") throw new UserError(t.locked);
      await tx.update(i).set(values).where(eq(i.id, id));
      await logActivity(tx, ownerId, {
        entityType: "invoice",
        entityId: id,
        action: "updated",
        summary: `${messages.activity.kinds.invoice} ${before.number}: ${formatMoney(
          before.total,
          before.currency as Currency,
        )} → ${formatMoney(totals.total, currency)}`,
      });
    }
    const invoiceId = id;
    const existing = new Set(
      (
        await tx
          .select({ id: s.invoiceItems.id })
          .from(s.invoiceItems)
          .where(and(live(s.invoiceItems, ownerId), eq(s.invoiceItems.invoiceId, invoiceId)))
      ).map((r) => r.id),
    );
    const itemIds: string[] = [];
    for (const [n, l] of lines.entries()) {
      const keepId = v.id ? v.items[n]?.id : "";
      if (keepId && existing.has(keepId)) {
        existing.delete(keepId);
        await tx.update(s.invoiceItems).set(l).where(eq(s.invoiceItems.id, keepId));
        itemIds.push(keepId);
      } else {
        const [row] = await tx
          .insert(s.invoiceItems)
          .values({ ownerId, invoiceId, ...l })
          .$returningId();
        itemIds.push(row!.id);
      }
    }
    if (existing.size) {
      const removed = [...existing];
      await tx
        .update(s.invoiceItems)
        .set({ deletedAt: new Date() })
        .where(inArray(s.invoiceItems.id, removed));
      await unbill(tx, ownerId, removed);
    }
    await refreshInvoice(tx, ownerId, invoiceId);
    await notificationsStale(tx, ownerId);
    return { invoiceId, itemIds };
  }
}

/** Time and revisions billed on these lines become unbilled again. */
async function unbill(tx: Tx, ownerId: string, itemIds: string[]) {
  if (!itemIds.length) return;
  for (const table of [s.timeEntries, s.revisions]) {
    await tx
      .update(table)
      .set({ invoiceItemId: null })
      .where(and(eq(table.ownerId, ownerId), inArray(table.invoiceItemId, itemIds)));
  }
}

export type DraftLine = {
  projectId: string;
  description: string;
  qtyMilli: number;
  unitMinor: bigint;
};

/**
 * Adds lines to the client's newest draft invoice in `currency`, or starts a new draft.
 * `link` runs in the same transaction with the new line ids (to mark time or revisions billed);
 * if it throws, nothing is saved. Returns the invoice id and number.
 */
export async function addToDraft(
  ownerId: string,
  draft: { clientId: string; currency: Currency; lines: DraftLine[] },
  link: (tx: Tx, itemIds: string[]) => Promise<void>,
) {
  const [current] = await db
    .select({ id: i.id })
    .from(i)
    .where(
      and(
        live(i, ownerId),
        eq(i.clientId, draft.clientId),
        eq(i.currency, draft.currency),
        eq(i.status, "draft"),
      ),
    )
    .orderBy(desc(i.createdAt))
    .limit(1);
  const added = draft.lines.map((l) => ({
    id: "",
    projectId: l.projectId,
    description: l.description,
    qty: formatQty(l.qtyMilli),
    unit: minorToInput(l.unitMinor, draft.currency),
  }));

  let input: z.output<typeof invoiceInput>;
  if (current) {
    const inv = await getInvoice(ownerId, current.id);
    if (!inv) throw new UserError(messages.trash.notFound);
    const base = invoiceToInput(inv);
    input = {
      ...base,
      id: inv.id,
      taxLabel: base.taxLabel ?? "",
      taxPercent: base.taxPercent ?? "",
      paymentProfileId: base.paymentProfileId ?? "",
      notes: base.notes ?? "",
      rateToBdt: base.rateToBdt ?? "",
      rateToReporting: base.rateToReporting ?? "",
      rateManual: base.rateManual ?? false,
      items: [
        ...base.items.map((x) => ({ ...x, id: x.id ?? "", projectId: x.projectId ?? "" })),
        ...added,
      ],
    };
  } else {
    const business = await getBusiness(ownerId);
    const today = todayKey();
    input = {
      clientId: draft.clientId,
      currency: draft.currency,
      issueDate: today,
      dueDate: addDays(today, business.invoiceDueDays),
      taxLabel: "",
      taxPercent: "",
      paymentProfileId: business.defaultPaymentProfileId,
      notes: "",
      rateToBdt: "",
      rateToReporting: "",
      rateManual: false,
      items: added,
    };
  }
  const prepared = await prepareInvoice(ownerId, input);
  return db.transaction(async (tx) => {
    const { invoiceId, itemIds } = await writeInvoice(tx, ownerId, input, prepared, {});
    await link(tx, itemIds.slice(itemIds.length - added.length));
    const [row] = await tx.select({ number: i.number }).from(i).where(eq(i.id, invoiceId));
    return { invoiceId, number: row!.number };
  });
}

/** Mark sent, back to draft, or void. */
export async function setInvoiceStatus(ownerId: string, id: string, to: "sent" | "draft" | "void") {
  return db.transaction(async (tx) => {
    const [inv] = await tx
      .select({ status: i.status, number: i.number })
      .from(i)
      .where(and(live(i, ownerId), eq(i.id, id)));
    if (!inv) throw new UserError(messages.trash.notFound);
    const [{ count } = { count: 0 }] = await tx
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(s.payments)
      .where(and(live(s.payments, ownerId), eq(s.payments.invoiceId, id)));

    if (to === "sent" && inv.status !== "draft") throw new UserError(t.notDraft);
    if (to === "draft" && (inv.status !== "sent" || count > 0)) throw new UserError(t.cantUnsend);
    if (to === "void") {
      if (inv.status === "void") return;
      if (count > 0) throw new UserError(t.voidHasPayments);
    }

    await tx
      .update(i)
      .set({
        status: to,
        ...(to === "sent" ? { sentAt: new Date() } : to === "draft" ? { sentAt: null } : {}),
      })
      .where(eq(i.id, id));
    if (to === "void") {
      const items = await tx
        .select({ id: s.invoiceItems.id })
        .from(s.invoiceItems)
        .where(and(eq(s.invoiceItems.ownerId, ownerId), eq(s.invoiceItems.invoiceId, id)));
      await unbill(
        tx,
        ownerId,
        items.map((x) => x.id),
      );
    }
    await logActivity(tx, ownerId, {
      entityType: "invoice",
      entityId: id,
      action: "status_changed",
      field: "status",
      before: inv.status,
      after: to,
      summary: `${messages.activity.kinds.invoice} ${inv.number}: ${t.status[inv.status]} → ${t.status[to]}`,
    });
    // After the "sent" line, so payments already made move it on to part-paid/paid in order.
    if (to === "sent") await refreshInvoice(tx, ownerId, id);
    await notificationsStale(tx, ownerId);
  });
}

/** The form's values for an existing invoice (to edit a draft, or to copy any invoice). */
export function invoiceToInput(inv: InvoiceDetail): InvoiceInput {
  return {
    clientId: inv.client.id,
    currency: inv.currency,
    issueDate: inv.issueDate,
    dueDate: inv.dueDate,
    taxLabel: inv.taxLabel ?? "",
    taxPercent: inv.taxBp ? formatPercentBp(inv.taxBp) : "",
    paymentProfileId: inv.paymentProfile?.id ?? "",
    notes: inv.notes ?? "",
    rateToBdt: inv.currency === "BDT" ? "" : inv.rateToBdt,
    rateToReporting: inv.currency === inv.reportingCurrency ? "" : inv.rateToReporting,
    rateManual: inv.rateManual,
    items: inv.items.map((x) => ({
      id: x.id,
      projectId: x.projectId ?? "",
      description: x.description,
      qty: formatQty(x.qtyMilli),
      unit: minorToInput(BigInt(x.unit), inv.currency),
    })),
  };
}

/** A new draft with the same client, lines and terms, dated today. Rates are fetched fresh. */
export async function copyInvoice(ownerId: string, id: string) {
  const inv = await getInvoice(ownerId, id);
  if (!inv) throw new UserError(messages.trash.notFound);
  const today = todayKey();
  const input = invoiceToInput(inv);
  return saveInvoice(ownerId, {
    ...input,
    issueDate: today,
    dueDate: addDays(today, inv.business.invoiceDueDays),
    rateToBdt: "",
    rateToReporting: "",
    rateManual: false,
    taxLabel: input.taxLabel ?? "",
    taxPercent: input.taxPercent ?? "",
    paymentProfileId: input.paymentProfileId ?? "",
    notes: input.notes ?? "",
    items: input.items.map((x) => ({ ...x, id: "", projectId: x.projectId ?? "" })),
  });
}

/** Open invoices past their due date, for the bell. */
export async function overdueInvoices(ownerId: string, today: string) {
  return db
    .select({
      id: i.id,
      number: i.number,
      dueDate: i.dueDate,
      clientName: s.clients.name,
    })
    .from(i)
    .innerJoin(s.clients, eq(s.clients.id, i.clientId))
    .where(
      and(
        live(i, ownerId),
        inArray(i.status, ["sent", "partially_paid"]),
        sql`${i.dueDate} < ${today}`,
      ),
    );
}
