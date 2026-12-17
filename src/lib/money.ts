/**
 * Money is always an integer count of minor units (cents, pence, paisa) plus an
 * ISO 4217 code. Never store or add floats.
 */
export const CURRENCIES = ["USD", "GBP", "EUR", "BDT"] as const;
export type Currency = (typeof CURRENCIES)[number];

export type Money = { minor: bigint; currency: Currency };

/** Minor units per major unit. All supported currencies use 2 decimals. */
export const MINOR_DIGITS: Record<Currency, number> = { USD: 2, GBP: 2, EUR: 2, BDT: 2 };

const SYMBOLS: Record<Currency, string> = { USD: "$", GBP: "£", EUR: "€", BDT: "৳" };

export function currencySymbol(currency: Currency): string {
  return SYMBOLS[currency];
}

/**
 * Parse a user-typed amount ("1,250.5") into minor units without going through floats.
 * Throws on anything that is not a plain decimal number with at most the currency's decimals.
 */
export function parseToMinor(input: string, currency: Currency): bigint {
  const digits = MINOR_DIGITS[currency];
  const cleaned = input.replace(/[,\s]/g, "");
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) throw new Error(`Not a valid amount: "${input}"`);
  const [, sign, whole = "0", frac = ""] = match;
  if (frac.length > digits) throw new Error(`Too many decimals for ${currency}: "${input}"`);
  const minor = BigInt(whole) * 10n ** BigInt(digits) + BigInt(frac.padEnd(digits, "0") || "0");
  return sign ? -minor : minor;
}

/** Format minor units with the currency symbol, e.g. 125050n USD -> "$1,250.50", BDT -> "৳1,250.50". */
export function formatMoney(minor: bigint, currency: Currency): string {
  const digits = MINOR_DIGITS[currency];
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const base = 10n ** BigInt(digits);
  const whole = (abs / base).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = (abs % base).toString().padStart(digits, "0");
  return `${negative ? "-" : ""}${SYMBOLS[currency]}${whole}${digits > 0 ? `.${frac}` : ""}`;
}

/** Minor units as a plain editable amount: 125050n → "1250.50" (no symbol, no commas). */
export function minorToInput(
  minor: bigint | string | null | undefined,
  currency: Currency,
): string {
  if (minor === null || minor === undefined || minor === "") return "";
  const value = BigInt(minor);
  const digits = MINOR_DIGITS[currency];
  const base = 10n ** BigInt(digits);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const frac = (abs % base).toString().padStart(digits, "0");
  return `${negative ? "-" : ""}${abs / base}${digits && frac !== "0".repeat(digits) ? `.${frac}` : ""}`;
}
