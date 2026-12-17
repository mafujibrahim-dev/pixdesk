/** Monthly repeats for retainers and recurring expenses. Pure date-key maths (Dhaka days). */
import { addMonths, daysInMonth } from "./date-range";

/** The `anchorDay` of a month, clamped to its last day: (2027-02, 31) → 2027-02-28. */
export function dayInMonth(month: string, anchorDay: number): string {
  const day = Math.min(anchorDay, daysInMonth(month));
  return `${month}-${String(day).padStart(2, "0")}`;
}

/** The same anchor day `n` months after `day`'s month. */
export function stepMonths(day: string, n: number, anchorDay: number): string {
  return dayInMonth(addMonths(day.slice(0, 7), n), anchorDay);
}

/** First date on `anchorDay` that is on or after `from`. */
export function firstOnOrAfter(from: string, anchorDay: number): string {
  const here = dayInMonth(from.slice(0, 7), anchorDay);
  return here >= from ? here : stepMonths(from, 1, anchorDay);
}

/** First date on `anchorDay` strictly after `from`. */
export function firstAfter(from: string, anchorDay: number): string {
  const here = dayInMonth(from.slice(0, 7), anchorDay);
  return here > from ? here : stepMonths(from, 1, anchorDay);
}

/** At most this many missed months are caught up in one go. */
export const MAX_CATCH_UP = 12;

/**
 * The runs that are due: every monthly date from `nextOn` up to and including `today`,
 * plus the `nextOn` to store afterwards. Missed months are caught up, oldest first.
 */
export function dueRuns(
  nextOn: string,
  anchorDay: number,
  today: string,
  max = MAX_CATCH_UP,
): { runs: string[]; nextOn: string } {
  const runs: string[] = [];
  let next = nextOn;
  while (next <= today && runs.length < max) {
    runs.push(next);
    next = stepMonths(next, 1, anchorDay);
  }
  // Still behind after the cap: skip ahead so the next run is in the future.
  while (next <= today) next = stepMonths(next, 1, anchorDay);
  return { runs, nextOn: next };
}

/** Next date a monthly expense repeats: a month after it was spent, but never in the past. */
export function firstRepeat(spentOn: string, today: string): string {
  const anchor = Number(spentOn.slice(8, 10));
  const next = stepMonths(spentOn, 1, anchor);
  return next > today ? next : firstAfter(today, anchor);
}
