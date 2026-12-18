/** Calendar ranges, deadline reminders and retainer run dates. Pure; days are Dhaka date keys. */
import { addDaysKey, weekdayOf, weekStart } from "./timekeeping";

export const CALENDAR_KINDS = [
  "deadline",
  "task",
  "follow_up",
  "payment_due",
  "invoice_due",
  "retainer",
] as const;
export type CalendarKind = (typeof CALENDAR_KINDS)[number];

export type CalendarEvent = {
  id: string;
  kind: CalendarKind;
  day: string;
  /** "HH:mm" for timed items (tasks, follow-ups). */
  time: string | null;
  title: string;
  subtitle: string | null;
  href: string;
  /** Past its day and still open. */
  overdue: boolean;
};

export type CalendarView = "month" | "week" | "agenda";

/** First and last day shown for a view around `day` (the month grid spans whole weeks). */
export function viewRange(view: CalendarView, day: string): { from: string; to: string } {
  if (view === "week") return { from: weekStart(day), to: addDaysKey(weekStart(day), 6) };
  const first = `${day.slice(0, 7)}-01`;
  const last = lastOfMonth(day);
  if (view === "agenda") return { from: first, to: last };
  return { from: weekStart(first), to: addDaysKey(weekStart(last), 6) };
}

export function lastOfMonth(day: string): string {
  const [y, m] = day.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${day.slice(0, 7)}-${String(d).padStart(2, "0")}`;
}

/** The same day one step earlier/later: a month for month and agenda views, a week otherwise. */
export function shiftView(view: CalendarView, day: string, dir: 1 | -1): string {
  if (view === "week") return addDaysKey(day, 7 * dir);
  const [y, m] = day.split("-").map(Number) as [number, number];
  const target = new Date(Date.UTC(y, m - 1 + dir, 1));
  return target.toISOString().slice(0, 10);
}

/** Days from `from` to `to`, in weeks of 7 (for the month grid). */
export function weeksOf(from: string, to: string): string[][] {
  const weeks: string[][] = [];
  for (let d = from; d <= to;) {
    const week: string[] = [];
    for (let i = 0; i < 7; i++, d = addDaysKey(d, 1)) week.push(d);
    weeks.push(week);
  }
  return weeks;
}

/** The last work day strictly before `day`. */
export function workDayBefore(day: string, workDays: readonly number[]): string {
  let d = addDaysKey(day, -1);
  for (let i = 0; i < 7 && workDays.length && !workDays.includes(weekdayOf(d)); i++) {
    d = addDaysKey(d, -1);
  }
  return d;
}

export type DeadlineReminder = { kind: "soon" | "today" | "overdue"; key: string };

/**
 * Which deadline reminder is due today for a project: "soon" from the work day before the
 * deadline, "today" on the day, "overdue" after it. Keys include the deadline, so moving it
 * gives fresh reminders, and each fires once.
 */
export function deadlineReminder(
  projectId: string,
  deadline: string,
  today: string,
  workDays: readonly number[],
): DeadlineReminder | null {
  if (today > deadline)
    return { kind: "overdue", key: `deadline_overdue:${projectId}:${deadline}` };
  if (today === deadline) return { kind: "today", key: `deadline_today:${projectId}:${deadline}` };
  if (today >= workDayBefore(deadline, workDays)) {
    return { kind: "soon", key: `deadline_soon:${projectId}:${deadline}` };
  }
  return null;
}

/** Retainer run dates in [from, to]: `nextOn`, then the same day of each following month. */
export function retainerRuns(nextOn: string, dayOfMonth: number, from: string, to: string) {
  const out: string[] = [];
  let [y, m] = nextOn.split("-").map(Number) as [number, number];
  let d = nextOn;
  for (let i = 0; i < 24 && d <= to; i++) {
    if (d >= from) out.push(d);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    d = `${y}-${String(m).padStart(2, "0")}-${String(dayOfMonth).padStart(2, "0")}`;
  }
  return out;
}
