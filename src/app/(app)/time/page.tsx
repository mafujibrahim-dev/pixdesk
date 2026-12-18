import { asc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { Suspense } from "react";
import { TimeView } from "@/components/time/time-view";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { DEFAULT_WORK_DAYS, todayKey } from "@/lib/time";
import { addDaysKey, isDayKey, weekStart } from "@/lib/timekeeping";
import { db, live, schema as s } from "@/server/core";
import { listTime, timeTargets } from "@/server/time";

export const metadata: Metadata = { title: messages.time.title };

const isUuid = (v?: string) => Boolean(v && /^[0-9a-f-]{36}$/i.test(v));

export default async function TimePage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; project?: string; client?: string }>;
}) {
  const owner = await requireOwner();
  const sp = await searchParams;
  const today = todayKey();
  const thisWeek = weekStart(today);
  const week = isDayKey(sp.week) && sp.week <= today ? weekStart(sp.week) : thisWeek;
  const project = isUuid(sp.project) ? sp.project! : "";
  const client = isUuid(sp.client) ? sp.client! : "";

  const [entries, targets, clients, settings] = await Promise.all([
    listTime(owner.id, {
      from: week,
      to: addDaysKey(week, 6),
      projectId: project || undefined,
      clientId: client || undefined,
    }),
    timeTargets(owner.id),
    db
      .select({ id: s.clients.id, name: s.clients.name })
      .from(s.clients)
      .where(live(s.clients, owner.id))
      .orderBy(asc(s.clients.name)),
    db
      .select({ workDays: s.settings.workDays })
      .from(s.settings)
      .where(eq(s.settings.ownerId, owner.id)),
  ]);

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Suspense>
        <TimeView
          entries={entries}
          targets={targets}
          clients={clients}
          week={week}
          thisWeek={thisWeek}
          workDays={settings[0]?.workDays ?? [...DEFAULT_WORK_DAYS]}
          filters={{ project, client }}
          today={today}
        />
      </Suspense>
    </div>
  );
}
