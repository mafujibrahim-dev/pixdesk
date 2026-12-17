import { TZDate } from "@date-fns/tz";
import { Sun } from "lucide-react";
import type { Metadata } from "next";
import { FollowUps } from "@/components/my-day/follow-ups";
import { QuickAdd } from "@/components/my-day/quick-add";
import type { ChecklistItem } from "@/components/tasks/checklist";
import { TaskList } from "@/components/tasks/task-list";
import { requireOwner } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { APP_TZ, todayKey } from "@/lib/time";
import { loadMyDay } from "@/server/dashboard";
import { projectOptions } from "@/server/projects";
import { checklistForTasks, type TaskRow } from "@/server/tasks";

const t = messages.myDay;

export const metadata: Metadata = { title: t.title };

function greeting(now: Date) {
  const hour = new TZDate(now, APP_TZ).getHours();
  return hour < 12 ? t.greeting.morning : hour < 17 ? t.greeting.afternoon : t.greeting.evening;
}

export default async function MyDayPage({
  searchParams,
}: {
  searchParams: Promise<{ add?: string }>;
}) {
  const { add } = await searchParams;
  const owner = await requireOwner();
  const now = new Date();
  const [day, options] = await Promise.all([loadMyDay(owner.id, now), projectOptions(owner.id)]);
  const all = [...day.overdue, ...day.today, ...day.pinned, ...day.done, ...day.upcoming];
  const items = await checklistForTasks(
    owner.id,
    all.filter((x) => x.checklistTotal > 0).map((x) => x.id),
  );
  const checklists: Record<string, ChecklistItem[]> = {};
  for (const i of items) if (i.taskId) (checklists[i.taskId] ??= []).push(i);

  const open = day.overdue.length + day.today.length + day.pinned.length;
  const list = (tasks: TaskRow[]) => (
    <TaskList tasks={tasks} projects={options} checklists={checklists} />
  );

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8">
      <header className="space-y-1">
        <p className="text-muted-foreground text-sm">{formatDate(todayKey(now))}</p>
        <h1 className="text-2xl font-semibold tracking-tight">{greeting(now)}</h1>
        <p className="text-muted-foreground text-sm">
          {fill(t.summary, { open, overdue: day.overdue.length, done: day.done.length })}
        </p>
      </header>

      <QuickAdd autoFocus={add === "1"} />

      {open === 0 && day.followUps.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-10 text-center">
          <Sun className="text-muted-foreground mb-3 size-8" aria-hidden />
          <h2 className="font-semibold">{t.allClear}</h2>
          <p className="text-muted-foreground mt-1 max-w-sm text-sm">{t.allClearBody}</p>
        </div>
      ) : null}

      {day.overdue.length ? (
        <Section title={t.overdue} count={day.overdue.length} tone="red">
          {list(day.overdue)}
        </Section>
      ) : null}
      {day.today.length ? (
        <Section title={t.today} count={day.today.length}>
          {list(day.today)}
        </Section>
      ) : null}
      {day.pinned.length ? (
        <Section title={t.pinned} count={day.pinned.length}>
          {list(day.pinned)}
        </Section>
      ) : null}
      {day.followUps.length ? (
        <Section title={t.followUps} count={day.followUps.length}>
          <FollowUps items={day.followUps} now={now.getTime()} />
        </Section>
      ) : null}
      <Section title={t.nextDays} count={day.upcoming.length}>
        {day.upcoming.length ? (
          list(day.upcoming)
        ) : (
          <p className="text-muted-foreground text-sm">{t.noUpcoming}</p>
        )}
      </Section>
      {day.done.length ? (
        <Section title={t.doneToday} count={day.done.length}>
          {list(day.done)}
        </Section>
      ) : null}
    </div>
  );
}

function Section({
  title,
  count,
  tone,
  children,
}: {
  title: string;
  count: number;
  tone?: "red";
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <h2
        className={
          tone === "red"
            ? "text-sm font-semibold text-red-600 dark:text-red-400"
            : "text-sm font-semibold"
        }
      >
        {title} <span className="text-muted-foreground font-normal tabular-nums">{count}</span>
      </h2>
      {children}
    </section>
  );
}
