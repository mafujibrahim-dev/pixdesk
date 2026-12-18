/** Time tracking maths: durations, week ranges and totals. Pure; times are whole seconds. */

/** A timer running longer than this is probably forgotten (10 hours). */
export const LONG_RUNNING_SECONDS = 10 * 3600;
/** One entry can't be longer than a day. */
export const MAX_ENTRY_SECONDS = 24 * 3600;

/**
 * Parses what people type for a duration. Returns seconds, or null if it isn't one.
 * "1h 30m", "1h30", "90m", "45 min", "1:30" (h:mm), "1.5" or "2" (hours).
 */
export function parseDuration(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return null;
  let seconds: number | null = null;

  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(s);
  const hm = /^(?:(\d+(?:\.\d+)?) ?h(?:ours?|rs?)?)? ?(?:(\d+) ?(?:m(?:in(?:utes?|s)?)?)?)?$/.exec(
    s,
  );
  if (clock) {
    seconds = Number(clock[1]) * 3600 + Number(clock[2]) * 60;
  } else if (/^\d+(\.\d+)?$/.test(s)) {
    seconds = Math.round(Number(s) * 3600);
  } else if (hm && (hm[1] || hm[2])) {
    seconds = Math.round(Number(hm[1] ?? 0) * 3600) + Number(hm[2] ?? 0) * 60;
  }
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return null;
  return seconds > MAX_ENTRY_SECONDS ? null : seconds;
}

/** "1h 30m", "45m", "2h", "<1m". */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return seconds > 0 ? "<1m" : "0m";
  const total = Math.floor(seconds / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${String(m).padStart(2, "0")}m` : `${h}h`;
}

/** Running clock: "0:04:09", "12:00:00". */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Hours with two decimals, as text for display or an invoice quantity: 5400 → "1.50". */
export function hoursText(seconds: number): string {
  return (Math.round((seconds / 3600) * 100) / 100).toFixed(2);
}

/** Whole seconds between two instants (never negative). */
export function secondsBetween(start: Date, end: Date): number {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));
}

/* ---- Calendar days as YYYY-MM-DD keys (no time zones: these are already Dhaka days) ---- */

function toUtc(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

function fromUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDaysKey(day: string, n: number): string {
  const d = toUtc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return fromUtc(d);
}

/** Day of week of a date key, 0 = Sunday. */
export function weekdayOf(day: string): number {
  return toUtc(day).getUTCDay();
}

/** The Sunday on or before `day`: weeks run Sunday to Saturday (the work week is Sun–Thu). */
export function weekStart(day: string): string {
  return addDaysKey(day, -weekdayOf(day));
}

/** The 7 days of the week starting `start`. */
export function weekDays(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysKey(start, i));
}

/** True for a well-formed YYYY-MM-DD. */
export function isDayKey(v: string | undefined | null): v is string {
  return Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v) && fromUtc(toUtc(v)) === v);
}

export type TimeFact = { day: string; seconds: number; billable: boolean };

/** Totals per day and overall, split billable / non-billable. */
export function timeTotals(entries: TimeFact[]) {
  const byDay = new Map<string, number>();
  let billable = 0;
  let other = 0;
  for (const e of entries) {
    byDay.set(e.day, (byDay.get(e.day) ?? 0) + e.seconds);
    if (e.billable) billable += e.seconds;
    else other += e.seconds;
  }
  return { byDay, billable, other, total: billable + other };
}
