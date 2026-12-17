import "server-only";
import { and, eq } from "drizzle-orm";
import { formatRate, invertRate, parseRate, rateFromNumber } from "@/lib/fx";
import { CURRENCIES, type Currency } from "@/lib/money";
import { todayKey } from "@/lib/time";
import { db, owned, schema as s } from "./core";

/**
 * Daily exchange rates. Fetched only when a form or save needs one, then cached per day in
 * `fx_rates`, so old dates never change and no scheduler is needed.
 *
 * Sources (free, no key):
 *  1. fawazahmed0 currency API (jsDelivr, mirror on pages.dev): has BDT and past dates.
 *  2. open.er-api.com: latest rates only, used for today when the first source has nothing yet.
 */

export type RateResult = { rate: string; source: string } | null;

const TIMEOUT_MS = 6000;

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).host}`);
  return res.json();
}

/** All supported quotes for 1 `base` on `day`, from the fawazahmed0 API. */
async function fromCurrencyApi(day: string, base: Currency, latest: boolean) {
  const tag = latest ? "latest" : day;
  const b = base.toLowerCase();
  const urls = [
    `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${tag}/v1/currencies/${b}.min.json`,
    `https://${tag}.currency-api.pages.dev/v1/currencies/${b}.min.json`,
  ];
  for (const url of urls) {
    try {
      const data = (await fetchJson(url)) as Record<string, Record<string, number>>;
      const table = data[b];
      if (!table) continue;
      const out: Partial<Record<Currency, string>> = {};
      for (const q of CURRENCIES) {
        const n = table[q.toLowerCase()];
        if (q !== base && typeof n === "number") out[q] = rateFromNumber(n);
      }
      return out;
    } catch {
      // try the next mirror
    }
  }
  return null;
}

async function fromOpenErApi(base: Currency) {
  try {
    const data = (await fetchJson(`https://open.er-api.com/v6/latest/${base}`)) as {
      result?: string;
      rates?: Record<string, number>;
    };
    if (data.result !== "success" || !data.rates) return null;
    const out: Partial<Record<Currency, string>> = {};
    for (const q of CURRENCIES) {
      const n = data.rates[q];
      if (q !== base && typeof n === "number") out[q] = rateFromNumber(n);
    }
    return out;
  } catch {
    return null;
  }
}

/** Units of `quote` per 1 `base` on `day` (a Dhaka YYYY-MM-DD). Null when every source fails. */
export async function getRate(
  ownerId: string,
  day: string,
  base: Currency,
  quote: Currency,
): Promise<RateResult> {
  if (base === quote) return { rate: "1", source: "same" };
  const today = todayKey();
  const when = day > today ? today : day;

  const cached = await readCache(ownerId, when, base, quote);
  if (cached) return cached;
  // The reverse pair may already be cached: 1 / rate.
  const reverse = await readCache(ownerId, when, quote, base);
  if (reverse)
    return { rate: formatRate(invertRate(parseRate(reverse.rate))), source: reverse.source };

  const isRecent = when >= addDays(today, -2);
  let quotes = await fromCurrencyApi(when, base, false);
  let source = "currency-api";
  if (!quotes?.[quote] && isRecent) {
    quotes = await fromCurrencyApi(when, base, true);
  }
  if (!quotes?.[quote] && isRecent) {
    quotes = await fromOpenErApi(base);
    source = "open.er-api";
  }
  const rate = quotes?.[quote];
  if (!quotes || !rate) return null;

  const rows = Object.entries(quotes).map(([q, r]) => ({
    ownerId,
    day: when,
    base,
    quote: q as Currency,
    rate: r,
    source,
  }));
  await db
    .insert(s.fxRates)
    .values(rows)
    .onConflictDoNothing({
      target: [s.fxRates.ownerId, s.fxRates.day, s.fxRates.base, s.fxRates.quote],
    });
  return { rate, source };
}

async function readCache(ownerId: string, day: string, base: Currency, quote: Currency) {
  const [row] = await db
    .select({ rate: s.fxRates.rate, source: s.fxRates.source })
    .from(s.fxRates)
    .where(
      and(
        owned(s.fxRates, ownerId),
        eq(s.fxRates.day, day),
        eq(s.fxRates.base, base),
        eq(s.fxRates.quote, quote),
      ),
    );
  return row ? { rate: formatRate(parseRate(row.rate)), source: row.source } : null;
}

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The reporting currency from settings (USD by default). */
export async function reportingCurrency(ownerId: string): Promise<Currency> {
  const [row] = await db
    .select({ c: s.settings.reportingCurrency })
    .from(s.settings)
    .where(eq(s.settings.ownerId, ownerId));
  const c = row?.c as Currency | undefined;
  return c && (CURRENCIES as readonly string[]).includes(c) ? c : "USD";
}

/** Both rates a money form needs for `currency` on `day`: to BDT and to the reporting currency. */
export async function ratesFor(ownerId: string, day: string, currency: Currency) {
  const reporting = await reportingCurrency(ownerId);
  const [toBdt, toReporting] = await Promise.all([
    getRate(ownerId, day, currency, "BDT"),
    getRate(ownerId, day, currency, reporting),
  ]);
  return { reportingCurrency: reporting, toBdt, toReporting };
}
