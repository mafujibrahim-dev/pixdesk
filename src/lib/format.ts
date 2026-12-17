import { TZDate } from "@date-fns/tz";
import { format, formatDistanceStrict } from "date-fns";
import { APP_TZ } from "./time";

/** "17 Dec 2026" (Dhaka). Accepts a UTC instant or a YYYY-MM-DD date key. */
export function formatDate(value: Date | string, tz: string = APP_TZ): string {
  if (typeof value === "string") {
    const [y, m, d] = value.split("-").map(Number);
    return format(new Date(y!, m! - 1, d!), "d MMM yyyy");
  }
  return format(new TZDate(value, tz), "d MMM yyyy");
}

/** "17 Dec, 17:00" (Dhaka). */
export function formatDateTime(value: Date, tz: string = APP_TZ): string {
  return format(new TZDate(value, tz), "d MMM, HH:mm");
}

/** "17:00" (Dhaka). */
export function formatTime(value: Date, tz: string = APP_TZ): string {
  return format(new TZDate(value, tz), "HH:mm");
}

/** "3 hours ago" / "in 2 days". */
export function relative(value: Date, now: Date = new Date()): string {
  return formatDistanceStrict(value, now, { addSuffix: true });
}

/** Value for <input type="datetime-local"> showing a UTC instant in Dhaka time. */
export function toLocalInput(value: Date | null | undefined, tz: string = APP_TZ): string {
  return value ? format(new TZDate(value, tz), "yyyy-MM-dd'T'HH:mm") : "";
}

/** Parses an <input type="datetime-local"> value typed in Dhaka time into a UTC instant. */
export function fromLocalInput(value: string, tz: string = APP_TZ): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number) as [number, number, number, number, number, number];
  return new Date(new TZDate(y, mo - 1, d, h, mi, tz).getTime());
}
