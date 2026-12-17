import { TZDate } from "@date-fns/tz";
import { addDays, format } from "date-fns";

/** The app's home timezone. "Today", due dates and reminders use this, never UTC. */
export const APP_TZ = "Asia/Dhaka";

/** Default work week: Sunday (0) to Thursday (4). Configurable in settings. */
export const DEFAULT_WORK_DAYS: readonly number[] = [0, 1, 2, 3, 4];

/** Calendar date (YYYY-MM-DD) of `instant` in `tz`. */
export function localDateKey(instant: Date, tz: string = APP_TZ): string {
  return format(new TZDate(instant, tz), "yyyy-MM-dd");
}

/** Today's date (YYYY-MM-DD) in Dhaka. */
export function todayKey(now: Date = new Date(), tz: string = APP_TZ): string {
  return localDateKey(now, tz);
}

/**
 * The UTC instants where the local day containing `instant` starts and ends
 * (end is exclusive). Use these for "due today" queries against UTC columns.
 */
export function localDayBounds(
  instant: Date = new Date(),
  tz: string = APP_TZ,
): { start: Date; end: Date } {
  const local = new TZDate(instant, tz);
  const start = new TZDate(local.getFullYear(), local.getMonth(), local.getDate(), tz);
  const end = addDays(start, 1);
  return { start: new Date(start.getTime()), end: new Date(end.getTime()) };
}

/** Day of week (0 = Sunday) of `instant` in `tz`. */
export function localWeekday(instant: Date, tz: string = APP_TZ): number {
  return new TZDate(instant, tz).getDay();
}

export function isWorkDay(
  instant: Date,
  workDays: readonly number[] = DEFAULT_WORK_DAYS,
  tz: string = APP_TZ,
): boolean {
  return workDays.includes(localWeekday(instant, tz));
}

/** Current wall-clock time in another timezone, e.g. "14:05" for a client's local-time chip. */
export function localTimeLabel(tz: string, now: Date = new Date()): string {
  return format(new TZDate(now, tz), "HH:mm");
}
