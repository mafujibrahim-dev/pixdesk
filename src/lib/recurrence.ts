import { TZDate } from "@date-fns/tz";
import { addDays, addMonths, getDaysInMonth } from "date-fns";
import { APP_TZ } from "./time";

/**
 * A small subset of RFC 5545 RRULE, enough for freelancer routines:
 *   FREQ=DAILY[;INTERVAL=n]
 *   FREQ=WEEKLY[;INTERVAL=n][;BYDAY=SU,TH]
 *   FREQ=MONTHLY[;INTERVAL=n][;BYMONTHDAY=15]
 * Occurrences keep the task's time of day in Dhaka.
 */
export type Freq = "DAILY" | "WEEKLY" | "MONTHLY";
export type Rule = { freq: Freq; interval: number; byDay: number[]; byMonthDay: number | null };

const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

export function parseRule(text: string | null | undefined): Rule | null {
  if (!text) return null;
  const parts = Object.fromEntries(
    text
      .split(";")
      .map((p) => p.split("="))
      .filter((kv): kv is [string, string] => kv.length === 2)
      .map(([k, v]) => [k.toUpperCase(), v.toUpperCase()]),
  );
  const freq = parts.FREQ;
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY") return null;
  const interval = Math.max(1, Math.min(52, Number(parts.INTERVAL ?? 1) || 1));
  const byDay = (parts.BYDAY ?? "")
    .split(",")
    .map((d) => DAYS.indexOf(d))
    .filter((d) => d >= 0)
    .sort();
  const md = Number(parts.BYMONTHDAY);
  return { freq, interval, byDay, byMonthDay: md >= 1 && md <= 31 ? md : null };
}

export function formatRule(rule: Rule): string {
  const parts = [`FREQ=${rule.freq}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.freq === "WEEKLY" && rule.byDay.length)
    parts.push(`BYDAY=${rule.byDay.map((d) => DAYS[d]).join(",")}`);
  if (rule.freq === "MONTHLY" && rule.byMonthDay) parts.push(`BYMONTHDAY=${rule.byMonthDay}`);
  return parts.join(";");
}

/** The next due instant after `due` (a UTC instant), evaluated in Dhaka time. */
export function nextOccurrence(due: Date, ruleText: string, tz: string = APP_TZ): Date | null {
  const rule = parseRule(ruleText);
  if (!rule) return null;
  const local = new TZDate(due, tz);

  if (rule.freq === "DAILY") return new Date(addDays(local, rule.interval).getTime());

  if (rule.freq === "WEEKLY") {
    const days = rule.byDay.length ? rule.byDay : [local.getDay()];
    for (let i = 1; i <= 7; i++) {
      const candidate = addDays(local, i);
      if (days.includes(candidate.getDay())) {
        // Wrapping into the next week skips (interval - 1) weeks.
        const wrapped = candidate.getDay() <= local.getDay();
        return new Date(addDays(candidate, wrapped ? (rule.interval - 1) * 7 : 0).getTime());
      }
    }
    return null;
  }

  // MONTHLY: same day of month (or BYMONTHDAY), clamped to short months.
  const day = rule.byMonthDay ?? local.getDate();
  const month = addMonths(new TZDate(local.getFullYear(), local.getMonth(), 1, tz), rule.interval);
  const clamped = Math.min(day, getDaysInMonth(month));
  return new Date(
    new TZDate(
      month.getFullYear(),
      month.getMonth(),
      clamped,
      local.getHours(),
      local.getMinutes(),
      tz,
    ).getTime(),
  );
}
