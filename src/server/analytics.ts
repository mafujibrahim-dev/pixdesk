import "server-only";
import { aliasedTable, and, desc, eq, gte, lt, lte, sql } from "drizzle-orm";
import {
  conversionBySource,
  feesByProfile,
  monthsBetween,
  previousPeriod,
  retention,
  revenueByMonth,
  ratePerHour,
  splitFees as split,
  sumBy,
  totals,
  type LeadFact,
  type PaymentFact,
  type Unit,
} from "@/lib/analytics";
import { messages } from "@/lib/i18n";
import type { Currency } from "@/lib/money";
import { fromLocalInput } from "@/lib/format";
import { availableSeconds } from "@/lib/hourly";
import { monthRange } from "@/lib/date-range";
import { DEFAULT_WORK_DAYS, localDayBounds, todayKey } from "@/lib/time";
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
const dayStart = (day: string) => localDayBounds(fromLocalInput(`${day}T12:00`)!).start;
const dayEnd = (day: string) => localDayBounds(fromLocalInput(`${day}T12:00`)!).end;

/** Finished time started between two Dhaka days, per client and per service type. */
async function loadHours(ownerId: string, from: string, to: string) {
  const te = s.timeEntries;
  const rows = await db
    .select({
      clientId: s.projects.clientId,
      clientName: s.clients.name,
      serviceType: s.projects.serviceType,
      seconds: sql<number>`coalesce(sum(${te.seconds}), 0)`.mapWith(Number),
    })
    .from(te)
    .innerJoin(s.projects, eq(s.projects.id, te.projectId))
    .innerJoin(s.clients, eq(s.clients.id, s.projects.clientId))
    .where(
      and(
        live(te, ownerId),
        sql`${te.endedAt} is not null`,
        gte(te.startedAt, dayStart(from)),
        lt(te.startedAt, dayEnd(to)),
      ),
    )
    .groupBy(s.projects.clientId, s.clients.name, s.projects.serviceType);
  const byClient = new Map<string, { label: string; seconds: number }>();
  const byService = new Map<string, { label: string; seconds: number }>();
  for (const r of rows) {
    const c = byClient.get(r.clientId) ?? { label: r.clientName, seconds: 0 };
    c.seconds += r.seconds;
    byClient.set(r.clientId, c);
    const key = r.serviceType ?? t.noService;
    const sv = byService.get(key) ?? { label: key, seconds: 0 };
    sv.seconds += r.seconds;
    byService.set(key, sv);
  }
  return { byClient, byService };
}

/** This month: hours logged (and billable) against the hours you can work. */
async function loadCapacity(ownerId: string, today: string) {
  const te = s.timeEntries;
  const month = monthRange(today.slice(0, 7));
  const [[settings], [logged]] = await Promise.all([
    db
      .select({ workDays: s.settings.workDays, minutes: s.settings.workMinutesPerDay })
      .from(s.settings)
      .where(eq(s.settings.ownerId, ownerId)),
    db
      .select({
        total: sql<number>`coalesce(sum(${te.seconds}), 0)`.mapWith(Number),
        billable:
          sql<number>`coalesce(sum(case when ${te.billable} then ${te.seconds} else 0 end), 0)`.mapWith(
            Number,
          ),
      })
      .from(te)
      .where(
        and(
          live(te, ownerId),
          sql`${te.endedAt} is not null`,
          gte(te.startedAt, dayStart(month.from)),
          lt(te.startedAt, dayEnd(month.to)),
        ),
      ),
  ]);
  const workDays = settings?.workDays ?? [...DEFAULT_WORK_DAYS];
  const minutes = settings?.minutes ?? 360;
  return {
    month: today.slice(0, 7),
    logged: logged?.total ?? 0,
    billable: logged?.billable ?? 0,
    available: availableSeconds(month.from, month.to, workDays, minutes),
    availableSoFar: availableSeconds(month.from, today, workDays, minutes),
    minutesPerDay: minutes,
  };
}

export async function loadAnalytics(ownerId: string, from: string, to: string) {
  const reporting = await reportingCurrency(ownerId);
  const prev = previousPeriod(from, to);
  const [payments, previous, allTime, leads, expenseRows, hours, capacity] = await Promise.all([
    loadPayments(ownerId, { from, to }, reporting),
    loadPayments(ownerId, prev, reporting),
    loadPayments(ownerId, null, reporting),
    loadLeads(ownerId),
    db
      .select({
        bdt: sql<string>`coalesce(sum(${s.expenses.amountBdtMinor}), 0)`,
        rep: sql<string>`coalesce(sum(case when ${s.expenses.reportingCurrency} = ${reporting} then ${s.expenses.amountReportingMinor} else 0 end), 0)`,
      })
      .from(s.expenses)
      .where(
        and(live(s.expenses, ownerId), gte(s.expenses.spentOn, from), lte(s.expenses.spentOn, to)),
      ),
    loadHours(ownerId, from, to),
    loadCapacity(ownerId, todayKey()),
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
      hourlyByClient: ratePerHour(payments, hours.byClient, (p) => p.clientId, unit).map((r) => ({
        key: r.key,
        value: r.value.toString(),
        seconds: r.seconds,
      })),
      hourlyByService: ratePerHour(
        payments,
        hours.byService,
        (p) => p.serviceType ?? t.noService,
        unit,
      ).map((r) => ({ key: r.key, value: r.value.toString(), seconds: r.seconds })),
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
    capacity,
  };
}
