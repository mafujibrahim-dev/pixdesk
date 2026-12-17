import Link from "next/link";
import { Badge, Progress } from "@/components/ui/misc";
import { statusTone } from "@/config/stages";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { todayKey } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { ProjectRow } from "@/server/projects";

const t = messages.projects;

/** Compact project rows with status and progress bar (client page, dashboard). */
export function ProjectSummaryList({
  projects,
  showClient = false,
}: {
  projects: ProjectRow[];
  showClient?: boolean;
}) {
  const today = todayKey();
  return (
    <ul className="divide-y rounded-lg border">
      {projects.map((p) => {
        const overdue = !p.statusClosed && p.deadline !== null && p.deadline < today;
        const done = p.counts.tasksDone + p.counts.itemsDone;
        const total = p.counts.tasksTotal + p.counts.itemsTotal;
        return (
          <li key={p.id}>
            <Link
              href={`/projects/${p.id}`}
              className="hover:bg-muted/40 block space-y-2 px-3 py-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{p.title}</span>
                {showClient ? (
                  <span className="text-muted-foreground text-sm">· {p.clientName}</span>
                ) : null}
                {p.statusName ? (
                  <Badge tone={statusTone(p.statusColor)}>{p.statusName}</Badge>
                ) : null}
                {p.deadline ? (
                  <span
                    className={cn(
                      "ml-auto text-xs",
                      overdue
                        ? "font-medium text-red-600 dark:text-red-400"
                        : "text-muted-foreground",
                    )}
                  >
                    {overdue ? `${t.overdue} · ` : ""}
                    {fill(t.deadline, { date: formatDate(p.deadline) })}
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-3">
                <Progress value={p.progress} label={t.progress} className="flex-1" />
                <span className="text-muted-foreground w-24 text-right text-xs tabular-nums">
                  {total ? fill(t.progressLabel, { done, total }) : "—"}
                </span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
