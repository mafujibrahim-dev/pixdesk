/** Effective hourly rate, capacity and billing time. Pure; money is bigint minor units. */
import { addDaysKey, weekdayOf } from "./timekeeping";

/** Amount per hour for `seconds` of work, rounded half up; null without time. */
export function perHour(amount: bigint, seconds: number): bigint | null {
  if (seconds <= 0) return null;
  const s = BigInt(Math.round(seconds));
  return (amount * 3600n * 2n + s) / (2n * s);
}

/** Invoice quantity in thousandths of an hour for `seconds` (exact minutes, rounded to 0.001 h). */
export function hoursQtyMilli(seconds: number): number {
  return Math.max(1, Math.round((seconds * 1000) / 3600));
}

/** Work days from `from` to `to` inclusive (date keys; 0 = Sunday). */
export function workDaysBetween(from: string, to: string, workDays: readonly number[]): number {
  let n = 0;
  for (let d = from; d <= to; d = addDaysKey(d, 1)) if (workDays.includes(weekdayOf(d))) n++;
  return n;
}

/** Hours you can work between two days: work days × your working minutes per day. */
export function availableSeconds(
  from: string,
  to: string,
  workDays: readonly number[],
  minutesPerDay: number,
): number {
  return workDaysBetween(from, to, workDays) * minutesPerDay * 60;
}

export type UnbilledEntry = {
  id: string;
  seconds: number;
  taskId: string | null;
  taskTitle: string | null;
};

/** Unbilled time grouped into invoice lines: one per task (others under the project), or one in total. */
export function timeLines(
  entries: UnbilledEntry[],
  by: "task" | "total",
  projectTitle: string,
): { description: string; seconds: number; entryIds: string[] }[] {
  const groups = new Map<string, { description: string; seconds: number; entryIds: string[] }>();
  for (const e of entries) {
    const key = by === "task" && e.taskId ? e.taskId : "";
    const description =
      by === "task" && e.taskTitle ? `${projectTitle}: ${e.taskTitle}` : projectTitle;
    const g = groups.get(key) ?? { description, seconds: 0, entryIds: [] };
    g.seconds += e.seconds;
    g.entryIds.push(e.id);
    groups.set(key, g);
  }
  // Untasked time last, so the task lines read first.
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "" ? 1 : 0) - (b === "" ? 1 : 0))
    .map(([, g]) => g);
}
