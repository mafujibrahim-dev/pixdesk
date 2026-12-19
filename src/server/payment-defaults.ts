import "server-only";
import { and, asc, eq, isNotNull } from "drizzle-orm";
import { suggestFees } from "@/lib/fx";
import type { Currency } from "@/lib/money";
import { db, live, schema as s } from "./core";
import { feeRule, listFeeProfiles, type FeeProfile } from "./money-settings";

/**
 * What a new payment defaults to when only some of it is given (API, Telegram /paid), the same
 * way the payment form fills itself in:
 * - client and currency from the invoice, else the project
 * - platform fee: the project's source platform, else the client's lead source (Upwork, Fiverr),
 *   else Direct
 * - withdrawal fee: your first active withdrawal profile
 */
export type PaymentRefs = {
  clientId?: string;
  projectId?: string | null;
  invoiceId?: string | null;
};

export async function paymentDefaults(ownerId: string, refs: PaymentRefs) {
  const invoice = refs.invoiceId
    ? (
        await db
          .select({ clientId: s.invoices.clientId, currency: s.invoices.currency })
          .from(s.invoices)
          .where(and(live(s.invoices, ownerId), eq(s.invoices.id, refs.invoiceId)))
      )[0]
    : undefined;
  // The invoice's first line with a project (as the payment form does).
  const invoiceProject = invoice
    ? (
        await db
          .select({ projectId: s.invoiceItems.projectId })
          .from(s.invoiceItems)
          .where(
            and(
              live(s.invoiceItems, ownerId),
              eq(s.invoiceItems.invoiceId, refs.invoiceId!),
              isNotNull(s.invoiceItems.projectId),
            ),
          )
          .orderBy(asc(s.invoiceItems.sortOrder))
          .limit(1)
      )[0]?.projectId
    : undefined;
  const projectId = refs.projectId || invoiceProject || null;
  const project = projectId
    ? (
        await db
          .select({
            clientId: s.projects.clientId,
            currency: s.projects.currency,
            sourcePlatform: s.projects.sourcePlatform,
          })
          .from(s.projects)
          .where(and(live(s.projects, ownerId), eq(s.projects.id, projectId)))
      )[0]
    : undefined;
  const clientId = refs.clientId ?? invoice?.clientId ?? project?.clientId;
  const leadSource = clientId
    ? (
        await db
          .select({ name: s.leadSources.name })
          .from(s.clients)
          .innerJoin(s.leadSources, eq(s.leadSources.id, s.clients.leadSourceId))
          .where(and(live(s.clients, ownerId), eq(s.clients.id, clientId)))
      )[0]?.name
    : undefined;

  const fees = await listFeeProfiles(ownerId);
  return {
    clientId,
    projectId,
    currency: (invoice?.currency ?? project?.currency) as Currency | undefined,
    platform: platformProfile(fees, project?.sourcePlatform ?? null, leadSource ?? null),
    withdrawal: fees.find((f) => f.kind === "withdrawal" && f.active),
    fees,
  };
}

export function platformProfile(
  fees: FeeProfile[],
  sourcePlatform: string | null,
  leadSource: string | null,
): FeeProfile | undefined {
  const active = fees.filter((f) => f.kind === "platform" && f.active);
  const byName = (name: string | null) =>
    name ? active.find((f) => f.name.toLowerCase() === name.trim().toLowerCase()) : undefined;
  return (
    byName(sourcePlatform) ??
    byName(leadSource) ??
    active.find((f) => f.name.toLowerCase() === "direct")
  );
}

/** Fee amounts for `gross` from the two profiles (platform first, then withdrawal on the rest). */
export function defaultFees(gross: bigint, platform?: FeeProfile, withdrawal?: FeeProfile) {
  return suggestFees(gross, feeRule(platform), feeRule(withdrawal));
}
