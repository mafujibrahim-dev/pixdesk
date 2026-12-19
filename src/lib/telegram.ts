import type { Currency } from "./money";
import { addDaysKey, weekdayOf } from "./timekeeping";

/* ------------------------------------------------------------------ */
/* Commands                                                            */
/* ------------------------------------------------------------------ */

export const BOT_COMMANDS = [
  { command: "today", description: "Today's tasks and follow-ups" },
  { command: "task", description: "Add a task: /task Send audit to Acme tomorrow" },
  { command: "lead", description: "Add a lead: /lead Jane Cooper jane@shop.com" },
  { command: "paid", description: "Log a payment: /paid acme $500" },
  { command: "help", description: "What I can do" },
] as const;

/** "/task@PixDeskBot Fix GTM" → { cmd: "task", args: "Fix GTM" }. Not a command → null. */
export function parseCommand(text: string): { cmd: string; args: string } | null {
  const m = /^\/([a-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i.exec(text.trim());
  return m ? { cmd: m[1]!.toLowerCase(), args: (m[2] ?? "").trim() } : null;
}

const WEEKDAYS: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};
const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");

function validDay(y: number, m: number, d: number) {
  return m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** A day of month without a year: this year, or next year if it has passed. */
function nextDate(today: string, month: number, day: number): string | null {
  let year = Number(today.slice(0, 4));
  if (!validDay(year, month, day) && !validDay(year + 1, month, day)) return null;
  let key = `${year}-${pad(month)}-${pad(day)}`;
  if (key < today || !validDay(year, month, day)) {
    year += 1;
    key = `${year}-${pad(month)}-${pad(day)}`;
  }
  return validDay(year, month, day) ? key : null;
}

/**
 * Splits a trailing due date off a task: "Send audit to Acme tomorrow" → title + day.
 * Understands today, tomorrow, a weekday (the next one; the same weekday means next week),
 * "25 dec", "dec 25", "25/12" and "2026-12-25", optionally after "on", "by" or "due".
 * Days are Dhaka days; `today` is "YYYY-MM-DD".
 */
export function splitDue(text: string, today: string): { title: string; due: string | null } {
  const words = text.trim().split(/\s+/);
  const tryTail = (n: number): string | null => {
    if (words.length <= n) return null;
    const tail = words.slice(-n).join(" ").toLowerCase().replace(/[.,]$/, "");
    if (n === 1) {
      if (tail === "today") return today;
      if (tail === "tomorrow" || tail === "tmrw" || tail === "tmr") return addDaysKey(today, 1);
      if (tail in WEEKDAYS) {
        const diff = (WEEKDAYS[tail]! - weekdayOf(today) + 7) % 7 || 7;
        return addDaysKey(today, diff);
      }
      let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tail);
      if (m && validDay(+m[1]!, +m[2]!, +m[3]!)) return tail;
      m = /^(\d{1,2})\/(\d{1,2})$/.exec(tail);
      if (m) return nextDate(today, +m[2]!, +m[1]!);
      return null;
    }
    const [a, b] = tail.split(" ") as [string, string];
    if (/^\d{1,2}$/.test(a) && b in MONTHS) return nextDate(today, MONTHS[b]!, +a);
    if (a in MONTHS && /^\d{1,2}$/.test(b)) return nextDate(today, MONTHS[a]!, +b);
    return null;
  };
  for (const n of [2, 1]) {
    const due = tryTail(n);
    if (!due) continue;
    let rest = words.slice(0, -n);
    if (rest.length > 1 && /^(on|by|due)$/i.test(rest[rest.length - 1]!)) rest = rest.slice(0, -1);
    return { title: rest.join(" "), due };
  }
  return { title: text.trim(), due: null };
}

const SYMBOLS: Record<string, Currency> = { $: "USD", "£": "GBP", "€": "EUR", "৳": "BDT" };
const CODES: Record<string, Currency> = {
  usd: "USD",
  gbp: "GBP",
  eur: "EUR",
  bdt: "BDT",
  tk: "BDT",
  taka: "BDT",
};

/**
 * "/paid acme corp $1,250.50" → client "acme corp", amount "1250.50", USD.
 * Also "500", "500 usd", "gbp 400", "£400", "৳5000", "5000tk". The amount comes last.
 */
export function parsePaid(
  args: string,
): { client: string; amount: string; currency: Currency | null } | { error: "format" } {
  const words = args.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return { error: "format" };
  let currency: Currency | null = null;
  const last = words[words.length - 1]!.toLowerCase();
  if (last in CODES && words.length >= 3) {
    currency = CODES[last]!;
    words.pop();
  }
  const raw = words.pop()!;
  const m = /^([$£€৳])?([a-z]{0,4}?)([\d,]+(?:\.\d{1,2})?)([a-z]{0,4})$/i.exec(raw);
  if (!m) return { error: "format" };
  const [, symbol, codeBefore, digits, codeAfter] = m;
  const code = (codeBefore || codeAfter || "").toLowerCase();
  if (code && !(code in CODES)) return { error: "format" };
  currency = (symbol ? SYMBOLS[symbol] : undefined) ?? (code ? CODES[code] : undefined) ?? currency;
  if (!currency && words.length >= 2) {
    const before = words[words.length - 1]!.toLowerCase();
    if (before in CODES) {
      currency = CODES[before]!;
      words.pop();
    }
  }
  const amount = digits!.replace(/,/g, "");
  if (!words.length || Number(amount) <= 0) return { error: "format" };
  return { client: words.join(" "), amount, currency };
}

/** "/lead Jane Cooper jane@shop.com +44 20 7946 0958" → name, email, phone. */
export function parseLeadCommand(args: string): {
  name: string;
  email: string | null;
  phone: string | null;
} {
  let rest = args.trim();
  const email = /\S+@\S+\.\S+/.exec(rest)?.[0] ?? null;
  if (email) rest = rest.replace(email, " ");
  const phone = /\+?\d[\d\s-]{6,}\d/.exec(rest)?.[0]?.trim() ?? null;
  if (phone) rest = rest.replace(phone, " ");
  return { name: rest.replace(/\s+/g, " ").trim(), email, phone };
}

/* ------------------------------------------------------------------ */
/* Alerts and the digest                                               */
/* ------------------------------------------------------------------ */

/** Alert kinds you can turn on or off, and the bell reminders each one sends to Telegram. */
export const ALERT_KINDS = [
  "urgent_tasks",
  "deadlines",
  "invoices",
  "leads",
  "timers",
  "webhooks",
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export function alertKindOf(type: string, important: boolean): AlertKind | null {
  if (type === "task_due_today" && important) return "urgent_tasks";
  if (type === "deadline_today" || type === "deadline_overdue") return "deadlines";
  if (type === "invoice_overdue") return "invoices";
  if (type === "new_lead" || type === "lead_enquiry") return "leads";
  if (type === "timer_long") return "timers";
  if (type === "webhook_paused") return "webhooks";
  return null;
}

/** 22:00–08:00 Dhaka: alerts wait for the morning digest. `minutes` = minutes since midnight. */
export function isQuietHour(minutes: number): boolean {
  return minutes >= 22 * 60 || minutes < 8 * 60;
}

/** Whether today's digest should go out now. */
export function digestDue(o: {
  minutes: number;
  digestMinutes: number;
  weekday: number;
  days: readonly number[];
  alsoWhenOverdue: boolean;
  hasOverdue: boolean;
  sentToday: boolean;
}): boolean {
  if (o.sentToday || o.minutes < o.digestMinutes) return false;
  return o.days.includes(o.weekday) || (o.alsoWhenOverdue && o.hasOverdue);
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export type DigestData = {
  /** "☀️ Good morning" for the digest, "📋 Today" for /today. */
  heading: string;
  dateLabel: string;
  today: { title: string; client: string | null; important: boolean; time: string | null }[];
  overdue: { title: string; client: string | null; days: number }[];
  followUps: { name: string; company: string | null }[];
  deadlines: { title: string; client: string; dayLabel: string }[];
  money: {
    openCount: number;
    dueLabel: string | null;
    overdue: { number: string; client: string; amount: string; days: number }[];
  };
  timer: { label: string; elapsed: string } | null;
  appUrl: string;
};

const MAX_LINES = 8;

function list<T>(items: T[], line: (x: T) => string): string[] {
  const out = items.slice(0, MAX_LINES).map((x) => `• ${line(x)}`);
  if (items.length > MAX_LINES) out.push(`  …and ${items.length - MAX_LINES} more`);
  return out;
}

/** The 9:00 message (Telegram HTML). Sections with nothing in them are left out. */
export function buildDigest(d: DigestData): string {
  const e = escapeHtml;
  const who = (c: string | null) => (c ? ` <i>· ${e(c)}</i>` : "");
  const lines: string[] = [`<b>${e(d.heading)}</b> · ${e(d.dateLabel)}`];
  const section = (title: string, body: string[]) => {
    if (body.length) lines.push("", title, ...body);
  };
  section(
    `📋 <b>Today (${d.today.length})</b>`,
    list(
      d.today,
      (x) =>
        `${x.important ? "🔴 " : ""}${x.time ? `${x.time} ` : ""}${e(x.title)}${who(x.client)}`,
    ),
  );
  section(
    `⚠️ <b>Overdue (${d.overdue.length})</b>`,
    list(d.overdue, (x) => `${e(x.title)}${who(x.client)} · ${x.days}d late`),
  );
  section(
    `📞 <b>Follow-ups (${d.followUps.length})</b>`,
    list(d.followUps, (x) => `${e(x.name)}${who(x.company)}`),
  );
  section(
    `🚩 <b>Deadlines this week</b>`,
    list(d.deadlines, (x) => `${e(x.title)}${who(x.client)} · ${e(x.dayLabel)}`),
  );
  if (d.money.openCount) {
    lines.push(
      "",
      `💰 <b>Money due</b>: ${d.money.openCount} open invoice${d.money.openCount === 1 ? "" : "s"}${d.money.dueLabel ? `, ${e(d.money.dueLabel)}` : ""}`,
    );
    lines.push(
      ...list(
        d.money.overdue,
        (x) => `${e(x.number)} · ${e(x.client)} · ${e(x.amount)} · ${x.days}d overdue`,
      ),
    );
  }
  if (d.timer) lines.push("", `⏱ Timer running: ${e(d.timer.label)} · ${e(d.timer.elapsed)}`);
  const empty =
    !d.today.length &&
    !d.overdue.length &&
    !d.followUps.length &&
    !d.deadlines.length &&
    !d.money.openCount;
  if (empty) lines.push("", "Nothing due today. 🎉");
  lines.push("", `<a href="${e(d.appUrl)}/my-day">Open My Day</a>`);
  return lines.join("\n").slice(0, 4000);
}
