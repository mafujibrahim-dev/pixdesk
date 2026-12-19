import { TZDate } from "@date-fns/tz";
import { MINOR_DIGITS, type Currency } from "./money";
import { APP_TZ } from "./time";

/**
 * How the REST API and webhooks write values:
 * - money: { amount: "1250.50", currency: "USD" } (decimal text, never a float)
 * - days: "YYYY-MM-DD" (Dhaka days); instants: ISO 8601 in UTC
 */
export type ApiMoney = { amount: string; currency: Currency };

export function apiMoney(
  minor: bigint | string | number | null | undefined,
  currency: Currency,
): ApiMoney | null {
  if (minor === null || minor === undefined || minor === "") return null;
  const value = BigInt(minor);
  const digits = MINOR_DIGITS[currency];
  const base = 10n ** BigInt(digits);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const frac = digits ? `.${(abs % base).toString().padStart(digits, "0")}` : "";
  return { amount: `${negative ? "-" : ""}${abs / base}${frac}`, currency };
}

export function apiInstant(d: Date | null | undefined): string | null {
  return d ? d.toISOString() : null;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;

/**
 * An instant from API input:
 * - "2026-12-20T09:30:00Z" or with an offset: exactly that instant
 * - "2026-12-20T09:30": that time in Dhaka
 * - "2026-12-20": that day in Dhaka at `dayTime` (default 17:00, the app's "end of day")
 * Returns null for anything else (including impossible dates like 2026-02-30).
 */
export function parseApiInstant(value: string, dayTime = "17:00"): Date | null {
  const v = value.trim();
  if (ZONED.test(v)) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const local = LOCAL.exec(v) ?? (DAY.test(v) ? LOCAL.exec(`${v}T${dayTime}`) : null);
  if (!local) return null;
  const [y, mo, d, h, mi, sec] = local.slice(1).map((x) => Number(x ?? 0)) as number[];
  if (!validDay(y!, mo!, d!) || h! > 23 || mi! > 59 || sec! > 59) return null;
  return new Date(new TZDate(y!, mo! - 1, d!, h!, mi!, sec!, APP_TZ).getTime());
}

/** A "YYYY-MM-DD" day that exists, or null. */
export function parseApiDay(value: string): string | null {
  const m = DAY.exec(value.trim());
  if (!m) return null;
  return validDay(Number(m[1]), Number(m[2]), Number(m[3])) ? m[0] : null;
}

function validDay(y: number, m: number, d: number) {
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/* Pages: an opaque cursor holding the offset of the next item. */

export const PAGE_DEFAULT = 50;
export const PAGE_MAX = 100;

export function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ o: offset })).toString("base64url");
}

export function decodeCursor(cursor: string | null): number | null {
  if (!cursor) return 0;
  try {
    const { o } = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { o: unknown };
    return Number.isInteger(o) && (o as number) >= 0 ? (o as number) : null;
  } catch {
    return null;
  }
}

export function pageLimit(value: string | null): number | null {
  if (value === null || value === "") return PAGE_DEFAULT;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= PAGE_MAX ? n : null;
}

export function paginate<T>(items: T[], offset: number, limit: number) {
  const data = items.slice(offset, offset + limit);
  const next = offset + limit < items.length ? encodeCursor(offset + limit) : null;
  return { data, nextCursor: next, total: items.length };
}
