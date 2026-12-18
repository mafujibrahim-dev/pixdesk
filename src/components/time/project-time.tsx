"use client";

import { Plus, Timer } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { fill, messages } from "@/lib/i18n";
import { formatDuration } from "@/lib/timekeeping";
import type { TimeRow, TimeTargets } from "@/server/time";
import { TimeEntryDialog } from "./time-entry-form";
import { TimeEntryItem } from "./time-entries";
import { startTimerOn, stopRunningTimer, useRunningTimer } from "./timer-store";

const t = messages.time;

/** Project page → Time tab: totals, entries, log time, start the timer on the project. */
export function ProjectTime({
  projectId,
  entries,
  targets,
  totals,
  today,
  summary,
  actions,
}: {
  projectId: string;
  entries: TimeRow[];
  targets: TimeTargets;
  totals: { total: number; billable: number; unbilled: number };
  today: string;
  /** Extra line under the totals (effective hourly rate, Phase 3b). */
  summary?: React.ReactNode;
  /** Extra buttons beside Start/Log time (Bill unbilled time). */
  actions?: React.ReactNode;
}) {
  const [form, setForm] = useState<{ entry?: TimeRow } | null>(null);
  const running = useRunningTimer();
  const mine = running?.projectId === projectId && !running.taskId;
  const [pending, start] = useTransition();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm">
            {fill(t.projectTotals, {
              total: formatDuration(totals.total),
              billable: formatDuration(totals.billable),
              unbilled: formatDuration(totals.unbilled),
            })}
          </p>
          {summary}
        </div>
        <div className="flex flex-wrap gap-2">
          {actions}
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() =>
              start(async () => {
                if (mine) await stopRunningTimer();
                else await startTimerOn({ projectId });
              })
            }
          >
            <Timer /> {mine ? t.stop : t.start}
          </Button>
          <Button size="sm" onClick={() => setForm({})}>
            <Plus /> {t.add}
          </Button>
        </div>
      </div>
      {entries.length ? (
        <ul className="divide-y rounded-lg border">
          {entries.map((e) => (
            <TimeEntryItem
              key={e.id}
              entry={{ ...e }}
              showProject={false}
              onEdit={() => setForm({ entry: e })}
            />
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
          {t.projectEmpty}
        </p>
      )}
      <TimeEntryDialog
        open={form !== null}
        onOpenChange={(o) => !o && setForm(null)}
        targets={targets}
        entry={form?.entry}
        defaults={{ projectId }}
        today={today}
      />
    </div>
  );
}
