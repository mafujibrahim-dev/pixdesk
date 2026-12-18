import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { CalendarView } from "@/components/calendar/calendar-view";
import { requireOwner } from "@/lib/auth/session";
import {
  CALENDAR_KINDS,
  viewRange,
  type CalendarKind,
  type CalendarView as View,
} from "@/lib/calendar";
import { messages } from "@/lib/i18n";
import { DEFAULT_WORK_DAYS, todayKey } from "@/lib/time";
import { isDayKey } from "@/lib/timekeeping";
import { calendarEvents } from "@/server/calendar";
import { db, schema as s } from "@/server/core";

export const metadata: Metadata = { title: messages.calendar.title };

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; date?: string; hide?: string }>;
}) {
  const owner = await requireOwner();
  const sp = await searchParams;
  const today = todayKey();
  const view: View = sp.view === "week" || sp.view === "agenda" ? sp.view : "month";
  const day = isDayKey(sp.date) ? sp.date : today;
  const hidden = (sp.hide ?? "")
    .split(",")
    .filter((k): k is CalendarKind => (CALENDAR_KINDS as readonly string[]).includes(k));
  const { from, to } = viewRange(view, day);

  const [events, [settings]] = await Promise.all([
    calendarEvents(owner.id, from, to, today),
    db
      .select({ workDays: s.settings.workDays })
      .from(s.settings)
      .where(eq(s.settings.ownerId, owner.id)),
  ]);

  return (
    <div className="mx-auto w-full max-w-6xl">
      <CalendarView
        view={view}
        day={day}
        from={from}
        to={to}
        today={today}
        events={events}
        hidden={hidden}
        workDays={settings?.workDays ?? [...DEFAULT_WORK_DAYS]}
      />
    </div>
  );
}
