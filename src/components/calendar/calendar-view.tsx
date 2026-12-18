import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  FileText,
  Flag,
  Repeat,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import {
  CALENDAR_KINDS,
  shiftView,
  weeksOf,
  type CalendarEvent,
  type CalendarKind,
  type CalendarView as View,
} from "@/lib/calendar";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { weekdayOf } from "@/lib/timekeeping";
import { cn } from "@/lib/utils";

const t = messages.calendar;

/** Icon + colour per kind. The label always goes with them, so colour is never the only cue. */
const KIND: Record<CalendarKind, { icon: LucideIcon; tone: string }> = {
  deadline: { icon: Flag, tone: "bg-violet-500/12 text-violet-800 dark:text-violet-200" },
  task: { icon: CalendarClock, tone: "bg-sky-500/12 text-sky-800 dark:text-sky-200" },
  follow_up: { icon: UserRound, tone: "bg-teal-500/12 text-teal-800 dark:text-teal-200" },
  payment_due: {
    icon: CircleDollarSign,
    tone: "bg-amber-500/15 text-amber-900 dark:text-amber-200",
  },
  invoice_due: { icon: FileText, tone: "bg-orange-500/12 text-orange-900 dark:text-orange-200" },
  retainer: { icon: Repeat, tone: "bg-emerald-500/12 text-emerald-800 dark:text-emerald-200" },
};

const toDate = (day: string) => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};

export function CalendarView({
  view,
  day,
  from,
  to,
  today,
  events,
  hidden,
  workDays,
}: {
  view: View;
  day: string;
  from: string;
  to: string;
  today: string;
  events: CalendarEvent[];
  hidden: CalendarKind[];
  workDays: number[];
}) {
  const href = (over: { view?: View; day?: string; hide?: CalendarKind[] }) => {
    const q = new URLSearchParams();
    const v = over.view ?? view;
    if (v !== "month") q.set("view", v);
    const d = over.day ?? day;
    if (d !== today) q.set("date", d);
    const h = over.hide ?? hidden;
    if (h.length) q.set("hide", h.join(","));
    const s = q.toString();
    return s ? `/calendar?${s}` : "/calendar";
  };
  const shown = events.filter((e) => !hidden.includes(e.kind));
  const byDay = new Map<string, CalendarEvent[]>();
  for (const e of shown) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
  const off = (d: string) => !workDays.includes(weekdayOf(d));

  const heading =
    view === "week" ? fill(t.weekOf, { date: formatDate(from) }) : format(toDate(day), "MMMM yyyy");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-semibold tracking-tight">{t.title}</h1>
        <div className="flex items-center gap-1">
          <Button asChild variant="outline" size="icon" className="size-8">
            <Link href={href({ day: shiftView(view, day, -1) })} aria-label={t.previous}>
              <ChevronLeft />
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={href({ day: today })}>{t.today}</Link>
          </Button>
          <Button asChild variant="outline" size="icon" className="size-8">
            <Link href={href({ day: shiftView(view, day, 1) })} aria-label={t.next}>
              <ChevronRight />
            </Link>
          </Button>
        </div>
        <div role="group" aria-label={t.view} className="bg-muted flex rounded-lg p-0.5">
          {(["month", "week", "agenda"] as const).map((v) => (
            <Link
              key={v}
              href={href({ view: v })}
              aria-current={v === view ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1 text-sm",
                v === view ? "bg-background font-medium shadow-sm" : "text-muted-foreground",
              )}
            >
              {t.views[v]}
            </Link>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-medium">{heading}</h2>
        <span className="text-muted-foreground text-sm">
          · {fill(t.count, { n: shown.length })}
        </span>
      </div>

      <div role="group" aria-label={t.filters} className="flex flex-wrap gap-1.5">
        {CALENDAR_KINDS.map((k) => {
          const on = !hidden.includes(k);
          const Icon = KIND[k].icon;
          return (
            <Link
              key={k}
              href={href({ hide: on ? [...hidden, k] : hidden.filter((x) => x !== k) })}
              aria-pressed={on}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs",
                on ? KIND[k].tone + " border-transparent" : "text-muted-foreground line-through",
              )}
            >
              <Icon className="size-3.5" aria-hidden />
              {t.kindsPlural[k]}
            </Link>
          );
        })}
      </div>

      {view === "agenda" ? (
        <Agenda byDay={byDay} today={today} off={off} />
      ) : view === "week" ? (
        <Week from={from} to={to} byDay={byDay} today={today} off={off} />
      ) : (
        <>
          <Month from={from} to={to} day={day} byDay={byDay} today={today} off={off} />
          {/* Phones get the agenda: a month grid is too small to read there. */}
          <div className="md:hidden">
            <Agenda byDay={byDay} today={today} off={off} />
          </div>
        </>
      )}
    </div>
  );
}

type Days = { byDay: Map<string, CalendarEvent[]>; today: string; off: (d: string) => boolean };

function Month({
  from,
  to,
  day,
  byDay,
  today,
  off,
}: Days & { from: string; to: string; day: string }) {
  const weeks = weeksOf(from, to);
  const month = day.slice(0, 7);
  return (
    <div className="hidden overflow-hidden rounded-xl border md:block">
      <div className="bg-muted/50 grid grid-cols-7 border-b">
        {weeks[0]!.map((d) => (
          <div key={d} className="text-muted-foreground px-2 py-1.5 text-xs font-medium">
            {format(toDate(d), "EEE")}
          </div>
        ))}
      </div>
      {weeks.map((week) => (
        <div key={week[0]} className="grid grid-cols-7 border-b last:border-b-0">
          {week.map((d) => {
            const items = byDay.get(d) ?? [];
            return (
              <div
                key={d}
                className={cn(
                  "min-h-28 space-y-1 border-r p-1.5 last:border-r-0",
                  off(d) && "bg-muted/40",
                  d.slice(0, 7) !== month && "opacity-55",
                )}
              >
                <DayNumber day={d} today={today} off={off(d)} />
                {items.slice(0, 4).map((e) => (
                  <Chip key={e.id} event={e} compact />
                ))}
                {items.length > 4 ? (
                  <p className="text-muted-foreground px-1 text-xs">
                    {fill(t.more, { n: items.length - 4 })}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Week({ from, to, byDay, today, off }: Days & { from: string; to: string }) {
  const days = weeksOf(from, to)[0]!;
  return (
    <ol className="divide-y rounded-xl border">
      {days.map((d) => {
        const items = byDay.get(d) ?? [];
        return (
          <li key={d} className={cn("flex gap-4 p-3", off(d) && "bg-muted/40")}>
            <div className="w-20 shrink-0">
              <p className="text-muted-foreground text-xs">{format(toDate(d), "EEE")}</p>
              <DayNumber day={d} today={today} off={off(d)} large />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              {items.length ? (
                items.map((e) => <Chip key={e.id} event={e} />)
              ) : (
                <p className="text-muted-foreground py-1 text-sm">
                  {off(d) ? t.dayOff : t.nothing}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Agenda({ byDay, today, off }: Days) {
  const days = [...byDay.keys()].sort();
  if (!days.length) {
    return (
      <div className="text-muted-foreground rounded-xl border border-dashed p-8 text-center text-sm">
        <p>{t.nothingRange}</p>
        <Button asChild className="mt-3" size="sm" variant="outline">
          <Link href="/projects?new=1">{t.newProject}</Link>
        </Button>
      </div>
    );
  }
  return (
    <ol className="space-y-4">
      {days.map((d) => (
        <li key={d} className="space-y-1.5">
          <h3
            className={cn(
              "text-sm font-medium",
              d === today && "text-primary",
              off(d) && "text-muted-foreground",
            )}
          >
            {format(toDate(d), "EEEE, d MMM")}
            {d === today ? ` · ${t.today}` : ""}
          </h3>
          {byDay.get(d)!.map((e) => (
            <Chip key={e.id} event={e} />
          ))}
        </li>
      ))}
    </ol>
  );
}

function DayNumber({
  day,
  today,
  off,
  large,
}: {
  day: string;
  today: string;
  off: boolean;
  large?: boolean;
}) {
  const isToday = day === today;
  return (
    <p
      className={cn(
        "inline-flex items-center justify-center rounded-full tabular-nums",
        large ? "text-lg font-semibold" : "size-6 text-xs",
        isToday && !large && "bg-primary text-primary-foreground font-semibold",
        isToday && large && "text-primary",
        off && !isToday && "text-muted-foreground",
      )}
      aria-label={isToday ? `${formatDate(day)} (${t.today})` : formatDate(day)}
    >
      {Number(day.slice(8))}
    </p>
  );
}

function Chip({ event: e, compact }: { event: CalendarEvent; compact?: boolean }) {
  const { icon: Icon, tone } = KIND[e.kind];
  const label = t.kinds[e.kind];
  return (
    <Link
      href={e.href}
      title={[label, e.time, e.title, e.subtitle, e.overdue ? t.overdue : null]
        .filter(Boolean)
        .join(" · ")}
      className={cn(
        "flex items-start gap-1.5 rounded-md hover:brightness-95 dark:hover:brightness-125",
        tone,
        compact ? "px-1.5 py-0.5 text-xs" : "px-2.5 py-1.5 text-sm",
      )}
    >
      <Icon className={cn("shrink-0", compact ? "mt-0.5 size-3" : "mt-0.5 size-4")} aria-hidden />
      <span className="sr-only">{label}: </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block", compact ? "truncate" : "break-words")}>
          {e.time ? <span className="tabular-nums opacity-80">{e.time} </span> : null}
          {e.title}
        </span>
        {!compact ? (
          <span className="block text-xs opacity-80">
            {[label, e.subtitle].filter(Boolean).join(" · ")}
            {e.overdue ? (
              <span className="ml-1 font-medium text-red-700 dark:text-red-300">· {t.overdue}</span>
            ) : null}
          </span>
        ) : e.overdue ? (
          <span className="block font-medium text-red-700 dark:text-red-300">{t.overdue}</span>
        ) : null}
      </span>
    </Link>
  );
}
