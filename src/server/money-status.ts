import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { messages } from "@/lib/i18n";
import { changeSummary } from "@/lib/activity-summary";
import { nextInvoiceStatus, nextProjectPaymentStatus } from "@/lib/payment-status";
import { live, logActivity, schema as s, type Tx } from "./core";

/**
 * Invoice and project payment status follow from their payments. Called after any payment is
 * saved, moved to Trash, restored or deleted for good.
 */

/** Sum of live payments (gross, in `currency`) against an invoice or project. */
async function paidSum(
  tx: Tx,
  ownerId: string,
  where: { invoiceId?: string; projectId?: string },
  currency: string,
): Promise<bigint> {
  const p = s.payments;
  const [row] = await tx
    .select({ sum: sql<string>`coalesce(sum(${p.grossMinor}), 0)::text` })
    .from(p)
    .where(
      and(
        live(p, ownerId),
        eq(p.currency, currency),
        where.invoiceId ? eq(p.invoiceId, where.invoiceId) : undefined,
        where.projectId ? eq(p.projectId, where.projectId) : undefined,
      ),
    );
  return BigInt(row?.sum ?? "0");
}

export async function refreshInvoice(tx: Tx, ownerId: string, invoiceId: string | null) {
  if (!invoiceId) return;
  const i = s.invoices;
  const [inv] = await tx
    .select({ status: i.status, total: i.totalMinor, currency: i.currency, number: i.number })
    .from(i)
    .where(and(live(i, ownerId), eq(i.id, invoiceId)));
  if (!inv) return;
  const paid = await paidSum(tx, ownerId, { invoiceId }, inv.currency);
  const next = nextInvoiceStatus(inv.status, inv.total, paid);
  if (next === inv.status) return;
  await tx.update(i).set({ status: next }).where(eq(i.id, invoiceId));
  const label = messages.invoices.status;
  await logActivity(tx, ownerId, {
    entityType: "invoice",
    entityId: invoiceId,
    action: "status_changed",
    field: "status",
    before: inv.status,
    after: next,
    summary: changeSummary(inv.number, label[inv.status], label[next]),
  });
}

export async function refreshProject(tx: Tx, ownerId: string, projectId: string | null) {
  if (!projectId) return;
  const p = s.projects;
  const [proj] = await tx
    .select({
      status: p.paymentStatus,
      value: p.valueMinor,
      currency: p.currency,
      title: p.title,
    })
    .from(p)
    .where(and(live(p, ownerId), eq(p.id, projectId)));
  if (!proj) return;
  const received = await paidSum(tx, ownerId, { projectId }, proj.currency);
  const next = nextProjectPaymentStatus(proj.status, proj.value, received);
  if (next === proj.status) return;
  await tx.update(p).set({ paymentStatus: next }).where(eq(p.id, projectId));
  const label = messages.projects.paymentStatus;
  await logActivity(tx, ownerId, {
    entityType: "project",
    entityId: projectId,
    action: "payment_status_changed",
    field: "paymentStatus",
    before: proj.status,
    after: next,
    summary: changeSummary(proj.title, label[proj.status], label[next]),
  });
}

/** After a payment changes: refresh everything it points at (before and after an edit). */
export async function refreshForPayments(
  tx: Tx,
  ownerId: string,
  refs: { invoiceId: string | null; projectId: string | null }[],
) {
  const invoices = new Set(refs.map((r) => r.invoiceId).filter(Boolean) as string[]);
  const projects = new Set(refs.map((r) => r.projectId).filter(Boolean) as string[]);
  for (const id of invoices) await refreshInvoice(tx, ownerId, id);
  for (const id of projects) await refreshProject(tx, ownerId, id);
}
