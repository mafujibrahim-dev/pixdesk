"use client";

import { LayoutTemplate, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useDelete } from "@/components/use-delete";
import { Button } from "@/components/ui/button";
import { Progress, Select } from "@/components/ui/misc";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { formatMoney } from "@/lib/money";
import { todayKey } from "@/lib/time";
import { saveProjectAsTemplateAction } from "@/server/actions/templates";
import { moveProjectAction } from "@/server/actions/work";
import type { ProjectRow } from "@/server/projects";
import { ProjectFormDialog, type ClientOption, type StatusOption } from "./project-form";

const t = messages.projects;

export function ProjectHeader({
  project: p,
  statuses,
  clients,
  revisionsUsed,
}: {
  project: ProjectRow;
  statuses: StatusOption[];
  clients: ClientOption[];
  revisionsUsed: number;
}) {
  const router = useRouter();
  const remove = useDelete();
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const overdue = !p.statusClosed && p.deadline !== null && p.deadline < todayKey();
  const amount = p.pricingType === "hourly" ? p.hourlyRateMinor : p.valueMinor;
  const done = p.counts.tasksDone + p.counts.itemsDone;
  const total = p.counts.tasksTotal + p.counts.itemsTotal;

  const changeStatus = (statusId: string) =>
    start(async () => {
      const res = await moveProjectAction({ id: p.id, statusId, orderedIds: [] });
      if (!res.ok) return void toast.error(res.error);
      toast.success(
        fill(t.moved, {
          name: p.title,
          status: statuses.find((s) => s.id === statusId)?.name ?? t.noStatus,
        }),
      );
    });

  return (
    <header className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-tight">{p.title}</h1>
          <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <Link href={`/clients/${p.clientId}`} className="hover:text-foreground hover:underline">
              {p.clientName}
            </Link>
            {p.serviceType ? <span>{p.serviceType}</span> : null}
            {amount ? (
              <span>
                {formatMoney(BigInt(amount), p.currency)}
                {p.pricingType === "hourly" ? "/h" : ""} · {t.pricing[p.pricingType]}
              </span>
            ) : null}
            {p.deadline ? (
              <span className={overdue ? "font-medium text-red-600 dark:text-red-400" : ""}>
                {overdue ? `${t.overdue} · ` : ""}
                {fill(t.deadline, { date: formatDate(p.deadline) })}
              </span>
            ) : null}
            {p.revisionsIncluded || revisionsUsed ? (
              <span
                className={
                  revisionsUsed > p.revisionsIncluded
                    ? "font-medium text-amber-700 dark:text-amber-300"
                    : ""
                }
              >
                {fill(t.revisions, { used: revisionsUsed, included: p.revisionsIncluded })}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select
            aria-label={t.fields.statusId}
            className="h-8 w-auto"
            value={p.statusId ?? ""}
            disabled={pending}
            onChange={(e) => changeStatus(e.target.value)}
          >
            <option value="">{t.noStatus}</option>
            {statuses.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <Pencil /> {messages.common.edit}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await saveProjectAsTemplateAction({ projectId: p.id });
                if (!res.ok) return void toast.error(res.error);
                toast.success(fill(messages.templates.savedAs, { name: res.data.name }), {
                  action: {
                    label: messages.templates.openTemplates,
                    onClick: () => router.push("/settings/templates"),
                  },
                });
              })
            }
          >
            <LayoutTemplate /> {messages.templates.saveAs}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={() =>
              remove(
                { type: "project", id: p.id, label: p.title },
                { onDeleted: () => router.push("/projects") },
              )
            }
          >
            <Trash2 /> {messages.common.delete}
          </Button>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Progress value={p.progress} label={t.progress} className="h-2 flex-1" />
        <span className="text-muted-foreground text-sm tabular-nums">
          {p.progress}% {total ? `· ${fill(t.progressLabel, { done, total })}` : ""}
        </span>
      </div>
      {p.description ? (
        <p className="text-muted-foreground text-sm whitespace-pre-wrap">{p.description}</p>
      ) : null}
      <ProjectFormDialog
        open={editing}
        onOpenChange={setEditing}
        project={p}
        clients={clients}
        statuses={statuses}
      />
    </header>
  );
}
