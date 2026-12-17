/**
 * Exchange rates and fee maths. Rates are exact decimals ("124.4483293100"), held in code as
 * bigint scaled by RATE_SCALE. Nothing here touches floating point once a rate is parsed.
 */
import { MINOR_DIGITS, type Currency } from "./money";

/** Rates keep 10 decimals, matching the numeric(20,10) DB columns. */
export const RATE_DECIMALS = 10;
export const RATE_SCALE = 10n ** BigInt(RATE_DECIMALS);
/** The scaled rate for "1": same-currency conversions. */
export const ONE = RATE_SCALE;

/** Integer division rounding half away from zero (0.5 cent → 1 cent). */
export function divRound(n: bigint, d: bigint): bigint {
  if (d <= 0n) throw new Error("divisor must be positive");
  const half = n >= 0n ? n * 2n + d : n * 2n - d;
  return half / (2n * d);
}

/** "124.45" → 1244500000000n. Accepts at most RATE_DECIMALS decimals; must be > 0. */
export function parseRate(input: string): bigint {
  const cleaned = input.trim().replace(/,/g, "");
  const match = /^(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) throw new Error(`Not a valid rate: "${input}"`);
  const [, whole = "0", frac = ""] = match;
  if (frac.length > RATE_DECIMALS) throw new Error(`Too many decimals in rate: "${input}"`);
  const scaled = BigInt(whole) * RATE_SCALE + BigInt(frac.padEnd(RATE_DECIMALS, "0") || "0");
  if (scaled <= 0n) throw new Error("Rate must be more than 0");
  return scaled;
}

/** True when `input` is a rate parseRate accepts. */
export function isRate(input: string): boolean {
  try {
    parseRate(input);
    return true;
  } catch {
    return false;
  }
}

/** Scaled rate → plain decimal string, no trailing zeros: 1244500000000n → "124.45". */
export function formatRate(scaled: bigint): string {
  const whole = scaled / RATE_SCALE;
  const frac = (scaled % RATE_SCALE).toString().padStart(RATE_DECIMALS, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

/** A rate from an outside API (a JS number) → exact decimal string, rounded to 10 places. */
export function rateFromNumber(n: number): string {
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Bad rate from API: ${n}`);
  return formatRate(parseRate(n.toFixed(RATE_DECIMALS)));
}

/** 1 / rate, for when an API only gives the other direction. */
export function invertRate(scaled: bigint): bigint {
  return divRound(RATE_SCALE * RATE_SCALE, scaled);
}

/** Converts minor units of `from` into minor units of `to` at `rate` (units of `to` per 1 `from`). */
export function convertMinor(amount: bigint, from: Currency, to: Currency, rate: bigint): bigint {
  const shift = MINOR_DIGITS[to] - MINOR_DIGITS[from];
  const num = amount * rate * (shift > 0 ? 10n ** BigInt(shift) : 1n);
  const den = RATE_SCALE * (shift < 0 ? 10n ** BigInt(-shift) : 1n);
  return divRound(num, den);
}

/* ------------------------------------------------------------------ */
/* Fees                                                                */
/* ------------------------------------------------------------------ */

/** A fee profile's numbers: percent in basis points (10% = 1000, 0.5% = 50) + fixed minor units. */
export type FeeRule = { percentBp: number; fixedMinor: bigint };

export const NO_FEE: FeeRule = { percentBp: 0, fixedMinor: 0n };

/** Fee on `base`: base × percent, rounded half-up, plus the fixed part. Never more than `base`. */
export function feeOn(base: bigint, rule: FeeRule): bigint {
  if (base <= 0n) return 0n;
  const fee = divRound(base * BigInt(rule.percentBp), 10_000n) + rule.fixedMinor;
  return fee > base ? base : fee < 0n ? 0n : fee;
}

/**
 * Suggested fees for a payment: the platform takes its cut of the gross, then the withdrawal
 * service takes its cut of what is left (that's how Upwork → Payoneer actually works).
 */
export function suggestFees(gross: bigint, platform: FeeRule, withdrawal: FeeRule) {
  const platformFee = feeOn(gross, platform);
  const withdrawalFee = feeOn(gross - platformFee, withdrawal);
  return { platformFee, withdrawalFee };
}

export type SettleInput = {
  gross: bigint;
  platformFee: bigint;
  withdrawalFee: bigint;
  currency: Currency;
  /** Units of BDT per 1 unit of `currency` (scaled). Ignored when currency is BDT. */
  rateToBdt: bigint;
  reportingCurrency: Currency;
  /** Units of the reporting currency per 1 unit of `currency` (scaled). */
  rateToReporting: bigint;
};

/**
 * The stored totals of a payment: net = gross − platform fee − withdrawal fee, then converted at
 * the rates saved on the payment. Called once when saving; the results are stored, never recomputed
 * from today's rates.
 */
export function settle(p: SettleInput) {
  if (p.platformFee < 0n || p.withdrawalFee < 0n) throw new Error("Fees can't be negative");
  const net = p.gross - p.platformFee - p.withdrawalFee;
  if (net < 0n) throw new Error("Fees are more than the amount");
  const toBdt = p.currency === "BDT" ? ONE : p.rateToBdt;
  const toRep = p.currency === p.reportingCurrency ? ONE : p.rateToReporting;
  return {
    net,
    grossBdt: convertMinor(p.gross, p.currency, "BDT", toBdt),
    netBdt: convertMinor(net, p.currency, "BDT", toBdt),
    grossReporting: convertMinor(p.gross, p.currency, p.reportingCurrency, toRep),
    netReporting: convertMinor(net, p.currency, p.reportingCurrency, toRep),
  };
}

/** Percent typed by the user ("2.5") → basis points (250). At most 2 decimals, 0–100. */
export function parsePercentBp(input: string): number {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) throw new Error(`Not a valid percent: "${input}"`);
  const bp = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (bp > 10_000) throw new Error("Percent can't be over 100");
  return bp;
}

/** 250 → "2.5" */
export function formatPercentBp(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = String(bp % 100)
    .padStart(2, "0")
    .replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : String(whole);
}
