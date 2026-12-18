"use client";

import { ChevronLeft, ChevronRight, Plus, Timer } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/misc";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { addDaysKey, formatDuration, timeTotals, weekDays } from "@/lib/timekeeping";
import { cn } from "@/lib/utils";
import type { TimeRow, TimeTargets } from "@/server/time";
import { TimeEntryDialog, type TimeEntryDefaults } from "./time-entry-form";
import { TimeEntryItem } from "./time-entries";
import { useElapsed } from "./timer-store";

const t = messages.time;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function TimeView({
  entries,
  targets,
  clients,
  week,
  thisWeek,
  workDays,
  filters,
  today,
}: {
  entries: TimeRow[];
  targets: TimeTargets;
  clients: { id: string; name: string }[];
  week: string;
  thisWeek: string;
  workDays: number[];
  filters: { project: string; client: string };
  today: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [form, setForm] = useState<{ entry?: TimeRow; defaults?: TimeEntryDefaults } | null>(null);

  // ?new=1 (Quick add) opens the form.
  useEffect(() => {
    if (params.get("new") !== "1") return;
    setForm({ defaults: { projectId: params.get("project") ?? undefined } });
    const next = new URLSearchParams(params);
    next.delete("new");
    next.delete("project");
    // Not router.replace: right after a navigation it can stall Next's router queue.
    window.history.replaceState(null, "", `${pathname}${next.size ? `?${next}` : ""}`);
  }, [params, pathname]);

  const go = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  // A running entry keeps counting on this page too.
  const running = entries.find((e) => e.running);
  const runningSeconds = useElapsed(running?.startedAt ?? null);
  const facts = entries.map((e) => ({
    day: e.day,
    seconds: e.running ? runningSeconds : e.seconds,
    billable: e.billable,
  }));
  const totals = timeTotals(facts);
  const days = weekDays(week);
  const filtered = Boolean(filters.project || filters.client);
  const projectList = targets.projects;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
        <Button onClick={() => setForm({})}>
          <Plus aria-hidden /> {t.add}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          aria-label={t.prevWeek}
          onClick={() => go({ week: addDaysKey(week, -7) })}
        >
          <ChevronLeft />
        </Button>
        <span className="min-w-40 text-center text-sm font-medium">
          {fill(t.week, { date: formatDate(week) })}
        </span>
        <Button
          variant="outline"
          size="icon"
          aria-label={t.nextWeek}
          disabled={week >= thisWeek}
          onClick={() => go({ week: addDaysKey(week, 7) })}
        >
          <ChevronRight />
        </Button>
        {week !== thisWeek ? (
          <Button variant="ghost" size="sm" onClick={() => go({ week: "" })}>
            {t.thisWeek}
          </Button>
        ) : null}
        <div className="ml-auto flex flex-wrap gap-2">
          <Select
            aria-label={t.allClients}
            className="w-44"
            value={filters.client}
            onChange={(e) => go({ client: e.target.value, project: "" })}
          >
            <option value="">{t.allClients}</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label={t.allProjects}
            className="w-52"
            value={filters.project}
            onChange={(e) => go({ project: e.target.value })}
          >
            <option value="">{t.allProjects}</option>
            {projectList.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} · {p.clientName}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <dl className="grid grid-cols-3 gap-3">
        {(
          [
            [t.totals.total, totals.total],
            [t.totals.billable, totals.billable],
            [t.totals.other, totals.other],
          ] as const
        ).map(([label, secs]) => (
          <div key={label} className="rounded-lg border p-4">
            <dt className="text-muted-foreground text-sm">{label}</dt>
            <dd className="mt-1 font-mono text-2xl font-semibold tabular-nums">
              {formatDuration(secs)}
            </dd>
          </div>
        ))}
      </dl>

      {/* Week strip: hours per day, work days highlighted */}
      <ol
        className="grid grid-cols-7 gap-1.5"
        aria-label={fill(t.week, { date: formatDate(week) })}
      >
        {days.map((d, i) => {
          const secs = totals.byDay.get(d) ?? 0;
          return (
            <li
              key={d}
              className={cn(
                "rounded-md border px-2 py-1.5 text-center",
                !workDays.includes(i) && "bg-muted/50",
                d === today && "border-primary",
              )}
            >
              <span className="text-muted-foreground block text-xs">
                {DAY_NAMES[i]} {Number(d.slice(8))}
              </span>
              <span className="block font-mono text-sm tabular-nums">
                {secs ? formatDuration(secs) : "–"}
              </span>
            </li>
          );
        })}
      </ol>

      {!entries.length ? (
        filtered ? (
          <p className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">
            {t.emptyFiltered}
          </p>
        ) : (
          <EmptyState
            icon={Timer}
            title={t.empty}
            body={messages.empty.time.body}
            cta={t.emptyCta}
            onClick={() => setForm({ defaults: { day: week <= today ? today : week } })}
          />
        )
      ) : (
        <div className="space-y-4">
          {[...days].reverse().map((d) => {
            const list = entries.filter((e) => e.day === d);
            if (!list.length) return null;
            return (
              <section key={d} aria-labelledby={`day-${d}`}>
                <h2
                  id={`day-${d}`}
                  className="mb-1.5 flex items-baseline justify-between text-sm font-medium"
                >
                  <span>
                    {DAY_NAMES[new Date(`${d}T12:00:00Z`).getUTCDay()]}, {formatDate(d)}
                  </span>
                  <span className="text-muted-foreground font-mono tabular-nums">
                    {formatDuration(totals.byDay.get(d) ?? 0)}
                  </span>
                </h2>
                <ul className="divide-y rounded-lg border">
                  {list.map((e) => (
                    <TimeEntryItem key={e.id} entry={e} onEdit={() => setForm({ entry: e })} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <TimeEntryDialog
        open={form !== null}
        onOpenChange={(o) => !o && setForm(null)}
        targets={targets}
        entry={form?.entry}
        defaults={form?.defaults}
        today={today}
      />
    </div>
  );
}
