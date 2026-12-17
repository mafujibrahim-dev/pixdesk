import "server-only";
import { aliasedTable, and, desc, eq, gte, lte, sql } from "drizzle-orm";
import {
  conversionBySource,
  feesByProfile,
  monthsBetween,
  previousPeriod,
  retention,
  revenueByMonth,
  splitFees as split,
  sumBy,
  totals,
  type LeadFact,
  type PaymentFact,
  type Unit,
} from "@/lib/analytics";
import { messages } from "@/lib/i18n";
import type { Currency } from "@/lib/money";
import { todayKey } from "@/lib/time";
import { db, live, schema as s } from "./core";
import { reportingCurrency } from "./fx";

const t = messages.analytics;

async function loadPayments(
  ownerId: string,
  range: { from: string; to: string } | null,
  reporting: Currency,
): Promise<PaymentFact[]> {
  const p = s.payments;
  const pf = aliasedTable(s.feeProfiles, "pf");
  const wf = aliasedTable(s.feeProfiles, "wf");
  const rows = await db
    .select({
      receivedOn: p.receivedOn,
      clientId: p.clientId,
      clientName: s.clients.name,
      serviceType: s.projects.serviceType,
      platform: pf.name,
      withdrawal: wf.name,
      currency: p.currency,
      platformFee: p.platformFeeMinor,
      rateToBdt: p.rateToBdt,
      rateToReporting: p.rateToReporting,
      reportingCurrency: p.reportingCurrency,
      grossBdt: p.grossBdtMinor,
      netBdt: p.netBdtMinor,
      grossRep: p.grossReportingMinor,
      netRep: p.netReportingMinor,
    })
    .from(p)
    .innerJoin(s.clients, eq(s.clients.id, p.clientId))
    .leftJoin(s.projects, eq(s.projects.id, p.projectId))
    .leftJoin(pf, eq(pf.id, p.platformFeeId))
    .leftJoin(wf, eq(wf.id, p.withdrawalFeeId))
    .where(
      and(
        live(p, ownerId),
        range ? gte(p.receivedOn, range.from) : undefined,
        range ? lte(p.receivedOn, range.to) : undefined,
      ),
    )
    .orderBy(desc(p.receivedOn));
  return (
    rows
      // A payment saved under an older reporting currency can't be mixed into this one's sums.
      .filter((r) => r.reportingCurrency === reporting)
      .map((r) => {
        const c = r.currency as Currency;
        return {
          receivedOn: r.receivedOn,
          clientId: r.clientId,
          clientName: r.clientName,
          serviceType: r.serviceType,
          platform: r.platform,
          withdrawal: r.withdrawal,
          bdt: split(r.grossBdt, r.netBdt, r.platformFee, c, "BDT", r.rateToBdt),
          rep: split(r.grossRep, r.netRep, r.platformFee, c, reporting, r.rateToReporting),
        };
      })
  );
}

async function loadLeads(ownerId: string): Promise<LeadFact[]> {
  const c = s.clients;
  const rows = await db
    .select({
      source: s.leadSources.name,
      created: c.createdAt,
      won: c.wonAt,
      lost: c.lostAt,
    })
    .from(c)
    .leftJoin(s.leadSources, eq(s.leadSources.id, c.leadSourceId))
    .where(live(c, ownerId));
  return rows.map((r) => ({
    source: r.source,
    createdOn: todayKey(r.created),
    wonOn: r.won ? todayKey(r.won) : null,
    lostOn: r.lost ? todayKey(r.lost) : null,
  }));
}

const str = (rows: { key: string; value: bigint }[]) =>
  rows.map((r) => ({ key: r.key, value: r.value.toString() }));

export type AnalyticsData = Awaited<ReturnType<typeof loadAnalytics>>;

/** Everything the Analytics page shows, in both ৳ and the reporting currency. */
export async function loadAnalytics(ownerId: string, from: string, to: string) {
  const reporting = await reportingCurrency(ownerId);
  const prev = previousPeriod(from, to);
  const [payments, previous, allTime, leads, expenseRows] = await Promise.all([
    loadPayments(ownerId, { from, to }, reporting),
    loadPayments(ownerId, prev, reporting),
    loadPayments(ownerId, null, reporting),
    loadLeads(ownerId),
    db
      .select({
        bdt: sql<string>`coalesce(sum(${s.expenses.amountBdtMinor}), 0)::text`,
        rep: sql<string>`coalesce(sum(case when ${s.expenses.reportingCurrency} = ${reporting} then ${s.expenses.amountReportingMinor} else 0 end), 0)::text`,
      })
      .from(s.expenses)
      .where(
        and(live(s.expenses, ownerId), gte(s.expenses.spentOn, from), lte(s.expenses.spentOn, to)),
      ),
  ]);
  const months = monthsBetween(from, to);
  const ret = retention(
    previous.map((p) => p.clientId),
    payments.map((p) => p.clientId),
  );

  const byUnit = (unit: Unit) => {
    const total = totals(payments, unit);
    const expenses = BigInt(expenseRows[0]?.[unit] ?? "0");
    return {
      totals: {
        gross: total.gross.toString(),
        platformFee: total.platformFee.toString(),
        withdrawalFee: total.withdrawalFee.toString(),
        net: total.net.toString(),
        expenses: expenses.toString(),
        profit: (total.net - expenses).toString(),
      },
      months: revenueByMonth(payments, months, unit).map((m) => ({
        month: m.month,
        gross: m.gross.toString(),
        net: m.net.toString(),
      })),
      byPlatform: str(
        sumBy(
          payments,
          (p) => p.platform,
          (p) => p[unit].gross,
          t.direct,
        ),
      ),
      byClient: str(
        sumBy(
          payments,
          (p) => p.clientName,
          (p) => p[unit].net,
          t.unknown,
        ).slice(0, 10),
      ),
      byService: str(
        sumBy(
          payments,
          (p) => p.serviceType,
          (p) => p[unit].net,
          t.noService,
        ),
      ),
      fees: str(feesByProfile(payments, unit, t.unknown)),
      lifetime: str(
        sumBy(
          allTime,
          (p) => p.clientName,
          (p) => p[unit].net,
          t.unknown,
        ).slice(0, 10),
      ),
    };
  };

  return {
    from,
    to,
    previous: prev,
    reportingCurrency: reporting,
    count: payments.length,
    bdt: byUnit("bdt"),
    rep: byUnit("rep"),
    retention: ret,
    conversion: conversionBySource(leads, from, to, t.unknown),
  };
}
