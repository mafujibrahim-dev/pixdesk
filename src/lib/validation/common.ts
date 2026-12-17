import { z } from "zod";
import { CURRENCIES, parseToMinor, type Currency } from "@/lib/money";
import { messages } from "@/lib/i18n";

const e = messages.errors;

/** Optional text field: trimmed, "" allowed, capped length. */
export const optText = (max: number) => z.string().trim().max(max, e.tooLong).default("");

export const reqText = (max: number) => z.string().trim().min(1, e.required).max(max, e.tooLong);

export const optUuid = z.union([z.literal(""), z.uuid()]).default("");

export const currency = z.enum(CURRENCIES);

/** "" or an amount the money parser accepts. */
export const optAmount = z
  .string()
  .trim()
  .max(20, e.tooLong)
  .default("")
  .refine((v) => {
    if (!v) return true;
    try {
      return parseToMinor(v, "USD") >= 0n;
    } catch {
      return false;
    }
  }, e.amount);

export function amountToMinor(v: string, c: Currency): bigint | null {
  return v ? parseToMinor(v, c) : null;
}

/** "" or a YYYY-MM-DD date. */
export const optDate = z.union([z.literal(""), z.iso.date(e.date)]).default("");

/** "" or a datetime-local value (YYYY-MM-DDTHH:mm), interpreted in Dhaka time. */
export const optDateTimeLocal = z
  .union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, e.date)])
  .default("");

/** Accepts "example.com" and adds https://; rejects anything that isn't http(s). */
export function normalizeUrl(v: string): string {
  if (!v) return "";
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  return withScheme;
}
export const optUrl = z
  .string()
  .trim()
  .max(500, e.tooLong)
  .default("")
  .refine((v) => {
    if (!v) return true;
    try {
      const u = new URL(normalizeUrl(v));
      return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".");
    } catch {
      return false;
    }
  }, e.url);
