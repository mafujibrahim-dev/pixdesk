/**
 * Analytics sums. Pure: the server loads rows, these add them up.
 * Every amount is a bigint in minor units, already converted at the rate stored on its row,
 * so a figure never changes when today's exchange rate does.
 */
import { addMonths } from "./date-range";
import { convertMinor, parseRate } from "./fx";
import type { Currency } from "./money";

/** One payment, in ৳ and in the reporting currency. */
export type PaymentFact = {
  receivedOn: string; // YYYY-MM-DD (Dhaka day)
  clientId: string;
  clientName: string;
  serviceType: string | null;
  platform: string | null; // platform fee profile name (Upwork, Fiverr, Direct…)
  withdrawal: string | null; // withdrawal fee profile name (Payoneer, Wise…)
  bdt: Money;
  rep: Money;
};
export type Money = { gross: bigint; platformFee: bigint; withdrawalFee: bigint; net: bigint };

export type Unit = "bdt" | "rep";

/** Months from `from` to `to` inclusive, as YYYY-MM. Capped so "all time" can't explode. */
export function monthsBetween(from: string, to: string, max = 60): string[] {
  const out: string[] = [];
  let m = from.slice(0, 7);
  const last = to.slice(0, 7);
  while (m <= last && out.length < max) {
    out.push(m);
    m = addMonths(m, 1);
  }
  return out;
}

export function revenueByMonth(payments: PaymentFact[], months: string[], unit: Unit) {
  const map = new Map(months.map((m) => [m, { month: m, gross: 0n, net: 0n }]));
  for (const p of payments) {
    const row = map.get(p.receivedOn.slice(0, 7));
    if (!row) continue;
    row.gross += p[unit].gross;
    row.net += p[unit].net;
  }
  return [...map.values()];
}

/** Sums `value` per key, biggest first. Empty keys are grouped under `other`. */
export function sumBy<T>(
  rows: T[],
  key: (r: T) => string | null,
  value: (r: T) => bigint,
  other: string,
): { key: string; value: bigint }[] {
  const map = new Map<string, bigint>();
  for (const r of rows) {
    const k = key(r)?.trim() || other;
    map.set(k, (map.get(k) ?? 0n) + value(r));
  }
  return [...map]
    .map(([k, v]) => ({ key: k, value: v }))
    .filter((r) => r.value !== 0n)
    .sort((a, b) => (b.value > a.value ? 1 : b.value < a.value ? -1 : a.key.localeCompare(b.key)));
}

/** What each platform and withdrawal method cost you. */
export function feesByProfile(payments: PaymentFact[], unit: Unit, other: string) {
  const rows = [
    ...payments.map((p) => ({ name: p.platform, fee: p[unit].platformFee })),
    ...payments.map((p) => ({ name: p.withdrawal, fee: p[unit].withdrawalFee })),
  ];
  return sumBy(
    rows,
    (r) => r.name,
    (r) => r.fee,
    other,
  );
}

export function totals(payments: PaymentFact[], unit: Unit): Money & { count: number } {
  const t = { gross: 0n, platformFee: 0n, withdrawalFee: 0n, net: 0n, count: payments.length };
  for (const p of payments) {
    t.gross += p[unit].gross;
    t.platformFee += p[unit].platformFee;
    t.withdrawalFee += p[unit].withdrawalFee;
    t.net += p[unit].net;
  }
  return t;
}

/**
 * Retention between two periods: a client is retained if they paid in both, churned if they
 * paid only in the previous one, new if they paid only in the current one.
 */
export function retention(previous: Iterable<string>, current: Iterable<string>) {
  const prev = new Set(previous);
  const curr = new Set(current);
  let retained = 0;
  for (const id of prev) if (curr.has(id)) retained++;
  const churned = prev.size - retained;
  return {
    retained,
    churned,
    new: curr.size - retained,
    rate: prev.size ? retained / prev.size : null,
    churnRate: prev.size ? churned / prev.size : null,
  };
}

/** The same-length period just before [from, to]. */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  const day = 86_400_000;
  const f = Date.parse(`${from}T00:00:00Z`);
  const t = Date.parse(`${to}T00:00:00Z`);
  const len = Math.round((t - f) / day) + 1;
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { from: iso(f - len * day), to: iso(f - day) };
}

export type LeadFact = {
  source: string | null;
  createdOn: string; // Dhaka day the lead was added
  wonOn: string | null;
  lostOn: string | null;
};

/**
 * Per lead source, for leads added in the range: how many, how many won and lost so far,
 * win rate (won ÷ decided) and average days from added to won.
 */
export function conversionBySource(leads: LeadFact[], from: string, to: string, other: string) {
  type Row = { source: string; leads: number; won: number; lost: number; days: number[] };
  const map = new Map<string, Row>();
  for (const l of leads) {
    if (l.createdOn < from || l.createdOn > to) continue;
    const source = l.source?.trim() || other;
    const row = map.get(source) ?? { source, leads: 0, won: 0, lost: 0, days: [] };
    row.leads++;
    if (l.wonOn) {
      row.won++;
      row.days.push(daysBetween(l.createdOn, l.wonOn));
    } else if (l.lostOn) {
      row.lost++;
    }
    map.set(source, row);
  }
  return [...map.values()]
    .map((r) => ({
      source: r.source,
      leads: r.leads,
      won: r.won,
      lost: r.lost,
      winRate: r.won + r.lost ? r.won / (r.won + r.lost) : null,
      avgDaysToClose: r.days.length
        ? Math.round(r.days.reduce((a, b) => a + b, 0) / r.days.length)
        : null,
    }))
    .sort((a, b) => b.leads - a.leads || a.source.localeCompare(b.source));
}

export function daysBetween(from: string, to: string): number {
  return Math.max(
    0,
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000),
  );
}

/**
 * A stored payment's fees in another currency, from the gross and net saved on the row (each at
 * the rate saved with it). The platform fee is converted at that same stored rate; the
 * withdrawal fee is the rest, so gross = fees + net exactly, whatever today's rate is.
 */
export function splitFees(
  gross: bigint,
  net: bigint,
  platformFee: bigint,
  currency: Currency,
  to: Currency,
  storedRate: string,
): Money {
  const pf =
    currency === to ? platformFee : convertMinor(platformFee, currency, to, parseRate(storedRate));
  return { gross, platformFee: pf, withdrawalFee: gross - net - pf, net };
}

/**
 * Effective hourly rate per group: net received in the range ÷ hours logged in the range.
 * Groups with time but no payments show 0/h; groups with payments but no time are left out.
 */
export function ratePerHour(
  payments: PaymentFact[],
  hours: Map<string, { label: string; seconds: number }>,
  keyOf: (p: PaymentFact) => string,
  unit: Unit,
): { key: string; value: bigint; seconds: number }[] {
  const net = new Map<string, bigint>();
  for (const p of payments) net.set(keyOf(p), (net.get(keyOf(p)) ?? 0n) + p[unit].net);
  const out: { key: string; value: bigint; seconds: number }[] = [];
  for (const [key, h] of hours) {
    if (h.seconds <= 0) continue;
    const s = BigInt(h.seconds);
    const amount = net.get(key) ?? 0n;
    out.push({ key: h.label, value: (amount * 3600n * 2n + s) / (2n * s), seconds: h.seconds });
  }
  return out.sort((a, b) => (b.value > a.value ? 1 : b.value < a.value ? -1 : 0));
}
