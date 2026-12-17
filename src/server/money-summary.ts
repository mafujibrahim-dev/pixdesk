import "server-only";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { convertMinor, parseRate } from "@/lib/fx";
import { isOverdue, receivables } from "@/lib/invoice";
import { monthRange } from "@/lib/date-range";
import type { Currency } from "@/lib/money";
import { db, live, schema as s } from "./core";
import { getRate, reportingCurrency } from "./fx";
import { listInvoices } from "./invoices";

type Amount = { currency: Currency; minor: string };

const asAmounts = (rows: { currency: string; minor: bigint }[]): Amount[] =>
  rows.map((r) => ({ currency: r.currency as Currency, minor: r.minor.toString() }));

export type ClientMoney = {
  reportingCurrency: Currency;
  payments: number;
  /** Gross received per currency (what the client paid). */
  gross: Amount[];
  /** Net after fees, each payment at its own stored rate. */
  netBdt: string;
  netReporting: string;
  /** Still owed on open invoices. */
  due: Amount[];
  overdue: number;
  expensesBdt: string;
  expensesReporting: string;
  profitBdt: string;
  profitReporting: string;
};

/** Lifetime value, due and profit for one client. Totals use the rates stored on each row. */
export async function clientMoney(
  ownerId: string,
  clientId: string,
  today: string,
): Promise<ClientMoney> {
  const p = s.payments;
  const x = s.expenses;
  const [pays, net, exp, invoices, reporting] = await Promise.all([
    db
      .select({ currency: p.currency, minor: sql<string>`sum(${p.grossMinor})::text` })
      .from(p)
      .where(and(live(p, ownerId), eq(p.clientId, clientId)))
      .groupBy(p.currency),
    db
      .select({
        count: sql<number>`count(*)::int`,
        bdt: sql<string>`coalesce(sum(${p.netBdtMinor}), 0)::text`,
        rep: sql<string>`coalesce(sum(${p.netReportingMinor}), 0)::text`,
      })
      .from(p)
      .where(and(live(p, ownerId), eq(p.clientId, clientId))),
    db
      .select({
        bdt: sql<string>`coalesce(sum(${x.amountBdtMinor}), 0)::text`,
        rep: sql<string>`coalesce(sum(${x.amountReportingMinor}), 0)::text`,
      })
      .from(x)
      .where(and(live(x, ownerId), eq(x.clientId, clientId))),
    listInvoices(ownerId, { clientId }),
    reportingCurrency(ownerId),
  ]);
  const n = net[0] ?? { count: 0, bdt: "0", rep: "0" };
  const e = exp[0] ?? { bdt: "0", rep: "0" };
  const owed = receivables(invoices, today);
  return {
    reportingCurrency: reporting,
    payments: n.count,
    gross: pays.map((r) => ({ currency: r.currency as Currency, minor: r.minor })),
    netBdt: n.bdt,
    netReporting: n.rep,
    due: asAmounts(owed.byCurrency),
    overdue: owed.overdue,
    expensesBdt: e.bdt,
    expensesReporting: e.rep,
    profitBdt: (BigInt(n.bdt) - BigInt(e.bdt)).toString(),
    profitReporting: (BigInt(n.rep) - BigInt(e.rep)).toString(),
  };
}

export type DashboardMoney = {
  outstanding: Amount[];
  /** Outstanding converted at today's rate. An estimate: the real rate is the payment day's. */
  outstandingBdtEstimate: string | null;
  month: string;
  received: { count: number; grossBdt: string; netBdt: string };
  overdueInvoices: {
    id: string;
    number: string;
    clientName: string;
    dueDate: string;
    currency: Currency;
    due: string;
  }[];
};

export async function dashboardMoney(ownerId: string, today: string): Promise<DashboardMoney> {
  const p = s.payments;
  const month = today.slice(0, 7);
  const range = monthRange(month);
  const [invoices, monthRows] = await Promise.all([
    listInvoices(ownerId),
    db
      .select({
        count: sql<number>`count(*)::int`,
        gross: sql<string>`coalesce(sum(${p.grossBdtMinor}), 0)::text`,
        net: sql<string>`coalesce(sum(${p.netBdtMinor}), 0)::text`,
      })
      .from(p)
      .where(and(live(p, ownerId), gte(p.receivedOn, range.from), lte(p.receivedOn, range.to))),
  ]);
  const owed = receivables(invoices, today);

  // ৳ estimate at today's rate; left out if any currency has no rate (offline API).
  let estimate: bigint | null = 0n;
  for (const o of owed.byCurrency) {
    const c = o.currency as Currency;
    const rate = c === "BDT" ? "1" : (await getRate(ownerId, today, c, "BDT"))?.rate;
    if (!rate) {
      estimate = null;
      break;
    }
    estimate += convertMinor(o.minor, c, "BDT", parseRate(rate));
  }

  const m = monthRows[0] ?? { count: 0, gross: "0", net: "0" };
  return {
    outstanding: asAmounts(owed.byCurrency),
    outstandingBdtEstimate:
      owed.byCurrency.length && estimate !== null ? estimate.toString() : null,
    month,
    received: { count: m.count, grossBdt: m.gross, netBdt: m.net },
    overdueInvoices: invoices
      .filter((r) => isOverdue(r.status, r.dueDate, today) && BigInt(r.total) > BigInt(r.paid))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 6)
      .map((r) => ({
        id: r.id,
        number: r.number,
        clientName: r.clientName,
        dueDate: r.dueDate,
        currency: r.currency,
        due: (BigInt(r.total) - BigInt(r.paid)).toString(),
      })),
  };
}
