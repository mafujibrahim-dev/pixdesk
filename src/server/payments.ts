import "server-only";
import { aliasedTable, and, asc, desc, eq, gte, lte, sql } from "drizzle-orm";
import type { z } from "zod";
import { formatRate, parseRate, settle } from "@/lib/fx";
import { fill, messages } from "@/lib/i18n";
import { formatMoney, parseToMinor, type Currency } from "@/lib/money";
import type { paymentInput } from "@/lib/validation/money";
import { db, live, logActivity, schema as s, UserError, type Tx } from "./core";
import { getRate, reportingCurrency } from "./fx";
import { listFeeProfiles, type FeeProfile } from "./money-settings";
import { refreshForPayments } from "./money-status";

const p = s.payments;
const t = messages.payments;

/** A payment as the browser sees it: bigints as strings. */
export type PaymentRow = {
  id: string;
  receivedOn: string;
  clientId: string;
  clientName: string;
  projectId: string | null;
  projectTitle: string | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
  currency: Currency;
  gross: string;
  platformFee: string;
  withdrawalFee: string;
  net: string;
  platformFeeId: string | null;
  platformFeeName: string | null;
  withdrawalFeeId: string | null;
  withdrawalFeeName: string | null;
  rateToBdt: string;
  rateToReporting: string;
  reportingCurrency: Currency;
  rateManual: boolean;
  grossBdt: string;
  netBdt: string;
  netReporting: string;
  method: string | null;
  note: string | null;
};

export type PaymentFilters = { from?: string; to?: string; clientId?: string };

export async function listPayments(ownerId: string, f: PaymentFilters = {}): Promise<PaymentRow[]> {
  const pf = aliasedTable(s.feeProfiles, "pf");
  const wf = aliasedTable(s.feeProfiles, "wf");
  const rows = await db
    .select({
      row: p,
      clientName: s.clients.name,
      projectTitle: s.projects.title,
      invoiceNumber: s.invoices.number,
      platformFeeName: pf.name,
      withdrawalFeeName: wf.name,
    })
    .from(p)
    .innerJoin(s.clients, eq(s.clients.id, p.clientId))
    .leftJoin(s.projects, eq(s.projects.id, p.projectId))
    .leftJoin(s.invoices, eq(s.invoices.id, p.invoiceId))
    .leftJoin(pf, eq(pf.id, p.platformFeeId))
    .leftJoin(wf, eq(wf.id, p.withdrawalFeeId))
    .where(
      and(
        live(p, ownerId),
        f.from ? gte(p.receivedOn, f.from) : undefined,
        f.to ? lte(p.receivedOn, f.to) : undefined,
        f.clientId ? eq(p.clientId, f.clientId) : undefined,
      ),
    )
    .orderBy(desc(p.receivedOn), desc(p.createdAt));
  return rows.map(({ row: r, ...j }) => ({
    id: r.id,
    receivedOn: r.receivedOn,
    clientId: r.clientId,
    clientName: j.clientName,
    projectId: r.projectId,
    projectTitle: j.projectTitle,
    invoiceId: r.invoiceId,
    invoiceNumber: j.invoiceNumber,
    currency: r.currency as Currency,
    gross: r.grossMinor.toString(),
    platformFee: r.platformFeeMinor.toString(),
    withdrawalFee: r.withdrawalFeeMinor.toString(),
    net: r.netMinor.toString(),
    platformFeeId: r.platformFeeId,
    platformFeeName: j.platformFeeName,
    withdrawalFeeId: r.withdrawalFeeId,
    withdrawalFeeName: j.withdrawalFeeName,
    rateToBdt: formatRate(parseRate(r.rateToBdt)),
    rateToReporting: formatRate(parseRate(r.rateToReporting)),
    reportingCurrency: r.reportingCurrency as Currency,
    rateManual: r.rateManual,
    grossBdt: r.grossBdtMinor.toString(),
    netBdt: r.netBdtMinor.toString(),
    netReporting: r.netReportingMinor.toString(),
    method: r.method,
    note: r.note,
  }));
}

export type PaymentFormOptions = {
  clients: { id: string; name: string }[];
  projects: {
    id: string;
    title: string;
    clientId: string;
    currency: Currency;
    sourcePlatform: string | null;
  }[];
  invoices: {
    id: string;
    number: string;
    clientId: string;
    projectId: string | null;
    currency: Currency;
    /** Still to pay, in minor units. */
    due: string;
  }[];
  fees: FeeProfile[];
  reportingCurrency: Currency;
};

/** Everything the payment form needs to fill itself in. */
export async function paymentFormOptions(ownerId: string): Promise<PaymentFormOptions> {
  const i = s.invoices;
  const paid = db
    .select({
      invoiceId: p.invoiceId,
      currency: p.currency,
      sum: sql<string>`sum(${p.grossMinor})`.as("sum"),
    })
    .from(p)
    .where(live(p, ownerId))
    .groupBy(p.invoiceId, p.currency)
    .as("paid");
  const firstProject = db
    .select({
      invoiceId: s.invoiceItems.invoiceId,
      projectId: sql<string | null>`(array_agg(${s.invoiceItems.projectId}))[1]`.as("project_id"),
    })
    .from(s.invoiceItems)
    .where(live(s.invoiceItems, ownerId))
    .groupBy(s.invoiceItems.invoiceId)
    .as("first_project");

  const [clients, projects, invoices, fees, reporting] = await Promise.all([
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
        sourcePlatform: s.projects.sourcePlatform,
      })
      .from(s.projects)
      .where(live(s.projects, ownerId))
      .orderBy(asc(s.projects.title)),
    db
      .select({
        id: i.id,
        number: i.number,
        clientId: i.clientId,
        currency: i.currency,
        total: i.totalMinor,
        paid: paid.sum,
        projectId: firstProject.projectId,
      })
      .from(i)
      .leftJoin(paid, and(eq(paid.invoiceId, i.id), eq(paid.currency, i.currency)))
      .leftJoin(firstProject, eq(firstProject.invoiceId, i.id))
      .where(and(live(i, ownerId), sql`${i.status} in ('sent', 'partially_paid', 'draft')`))
      .orderBy(desc(i.issueDate)),
    listFeeProfiles(ownerId),
    reportingCurrency(ownerId),
  ]);
  return {
    clients,
    projects: projects.map((x) => ({ ...x, currency: x.currency as Currency })),
    invoices: invoices.map((x) => ({
      id: x.id,
      number: x.number,
      clientId: x.clientId,
      projectId: x.projectId,
      currency: x.currency as Currency,
      due: (x.total - BigInt(x.paid ?? "0")).toString(),
    })),
    fees,
    reportingCurrency: reporting,
  };
}

/** Checks that the client, project, invoice and fee profiles belong to the owner and fit together. */
export async function checkRefs(tx: Tx, ownerId: string, v: z.output<typeof paymentInput>) {
  const [client] = await tx
    .select({ name: s.clients.name })
    .from(s.clients)
    .where(and(live(s.clients, ownerId), eq(s.clients.id, v.clientId)));
  if (!client) throw new UserError(messages.trash.notFound);
  if (v.projectId) {
    const [proj] = await tx
      .select({ clientId: s.projects.clientId })
      .from(s.projects)
      .where(and(live(s.projects, ownerId), eq(s.projects.id, v.projectId)));
    if (!proj) throw new UserError(messages.trash.notFound);
    if (proj.clientId !== v.clientId) throw new UserError(t.projectOtherClient);
  }
  if (v.invoiceId) {
    const [inv] = await tx
      .select({
        clientId: s.invoices.clientId,
        currency: s.invoices.currency,
        status: s.invoices.status,
      })
      .from(s.invoices)
      .where(and(live(s.invoices, ownerId), eq(s.invoices.id, v.invoiceId)));
    if (!inv) throw new UserError(messages.trash.notFound);
    if (inv.clientId !== v.clientId) throw new UserError(t.invoiceOtherClient);
    if (inv.currency !== v.currency) {
      throw new UserError(fill(t.invoiceCurrency, { currency: inv.currency }));
    }
    if (inv.status === "void") throw new UserError(t.invoiceVoid);
  }
  for (const [id, kind] of [
    [v.platformFeeId, "platform"],
    [v.withdrawalFeeId, "withdrawal"],
  ] as const) {
    if (!id) continue;
    const [fee] = await tx
      .select({ kind: s.feeProfiles.kind })
      .from(s.feeProfiles)
      .where(and(live(s.feeProfiles, ownerId), eq(s.feeProfiles.id, id)));
    if (!fee || fee.kind !== kind) throw new UserError(messages.trash.notFound);
  }
  return client.name;
}

/**
 * The row a payment form input becomes: the day's rates (fetched once, then cached) unless typed,
 * fees, net and the converted totals. Shared with CSV import.
 */
export async function paymentValues(
  ownerId: string,
  v: z.output<typeof paymentInput>,
  reporting?: Currency,
) {
  const currency = v.currency;
  reporting ??= await reportingCurrency(ownerId);

  // A typed rate wins; otherwise the day's rate (fetched once, then cached).
  const bdtRate = v.rateToBdt
    ? v.rateToBdt
    : (await getRate(ownerId, v.receivedOn, currency, "BDT"))?.rate;
  if (!bdtRate) throw new UserError(t.rateUnavailable);
  const repRate = v.rateToReporting
    ? v.rateToReporting
    : (await getRate(ownerId, v.receivedOn, currency, reporting))?.rate;
  if (!repRate) throw new UserError(t.rateUnavailable);

  const gross = parseToMinor(v.gross, currency);
  const platformFee = v.platformFee ? parseToMinor(v.platformFee, currency) : 0n;
  const withdrawalFee = v.withdrawalFee ? parseToMinor(v.withdrawalFee, currency) : 0n;
  const totals = settle({
    gross,
    platformFee,
    withdrawalFee,
    currency,
    rateToBdt: parseRate(bdtRate),
    reportingCurrency: reporting,
    rateToReporting: parseRate(repRate),
  });

  const values = {
    clientId: v.clientId,
    projectId: v.projectId || null,
    invoiceId: v.invoiceId || null,
    receivedOn: v.receivedOn,
    currency,
    grossMinor: gross,
    platformFeeMinor: platformFee,
    withdrawalFeeMinor: withdrawalFee,
    netMinor: totals.net,
    platformFeeId: v.platformFeeId || null,
    withdrawalFeeId: v.withdrawalFeeId || null,
    rateToBdt: currency === "BDT" ? "1" : bdtRate,
    reportingCurrency: reporting,
    rateToReporting: currency === reporting ? "1" : repRate,
    rateManual: currency !== "BDT" && v.rateManual,
    grossBdtMinor: totals.grossBdt,
    netBdtMinor: totals.netBdt,
    grossReportingMinor: totals.grossReporting,
    netReportingMinor: totals.netReporting,
    method: v.method || null,
    note: v.note || null,
  };
  return { values, gross, currency, totals };
}

export async function savePayment(ownerId: string, v: z.output<typeof paymentInput>) {
  const { values, gross, currency, totals } = await paymentValues(ownerId, v);

  return db.transaction(async (tx) => {
    const clientName = await checkRefs(tx, ownerId, v);
    const label = `${formatMoney(gross, currency)} · ${clientName}`;
    const netLabel = formatMoney(totals.netBdt, "BDT");

    if (!v.id) {
      const [row] = await tx
        .insert(p)
        .values({ ownerId, ...values })
        .returning({ id: p.id });
      if (!row) throw new Error("insert failed");
      await logActivity(tx, ownerId, {
        entityType: "payment",
        entityId: row.id,
        action: "created",
        summary: `${messages.activity.kinds.payment} ${label}: ${fill(t.loggedNet, { net: netLabel })}`,
      });
      await refreshForPayments(tx, ownerId, [values]);
      return row.id;
    }

    const [before] = await tx
      .select({ invoiceId: p.invoiceId, projectId: p.projectId, netBdt: p.netBdtMinor })
      .from(p)
      .where(and(live(p, ownerId), eq(p.id, v.id)));
    if (!before) throw new UserError(messages.trash.notFound);
    await tx.update(p).set(values).where(eq(p.id, v.id));
    await logActivity(tx, ownerId, {
      entityType: "payment",
      entityId: v.id,
      action: "updated",
      summary: `${messages.activity.kinds.payment} ${label}: ${formatMoney(before.netBdt, "BDT")} → ${netLabel}`,
    });
    await refreshForPayments(tx, ownerId, [before, values]);
    return v.id;
  });
}

/** Totals for a list of payments: gross per currency, plus net in BDT and the reporting currency. */
export function paymentTotals(rows: PaymentRow[]) {
  const gross = new Map<Currency, bigint>();
  let netBdt = 0n;
  let fees = 0n;
  let feesBdt = 0n;
  for (const r of rows) {
    gross.set(r.currency, (gross.get(r.currency) ?? 0n) + BigInt(r.gross));
    netBdt += BigInt(r.netBdt);
    fees += BigInt(r.platformFee) + BigInt(r.withdrawalFee);
    // Fees in BDT at the payment's own stored rate.
    feesBdt += BigInt(r.grossBdt) - BigInt(r.netBdt);
  }
  return {
    gross: [...gross.entries()].map(([currency, minor]) => ({ currency, minor: minor.toString() })),
    netBdt: netBdt.toString(),
    feesBdt: feesBdt.toString(),
    count: rows.length,
    hasFees: fees > 0n,
  };
}
