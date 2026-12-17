"use client";

import { FolderKanban, Kanban, List, ListTodo, Plus } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { TaskList } from "@/components/tasks/task-list";
import { TaskFormDialog, type ProjectOption } from "@/components/tasks/task-form";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/misc";
import { fill, messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ProjectRow } from "@/server/projects";
import type { TaskRow } from "@/server/tasks";
import { ProjectBoard } from "./project-board";
import { ProjectFormDialog, type ClientOption, type StatusOption } from "./project-form";
import { ProjectSummaryList } from "./project-summary-list";

const t = messages.projects;
type View = "board" | "list" | "personal";

export function ProjectsView({
  projects,
  statuses,
  clients,
  personal,
  projectOptions,
}: {
  projects: ProjectRow[];
  statuses: StatusOption[];
  clients: ClientOption[];
  personal: TaskRow[];
  projectOptions: ProjectOption[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const raw = params.get("view");
  const view: View = raw === "list" || raw === "personal" ? raw : "board";
  const [formOpen, setFormOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [defaultClient, setDefaultClient] = useState("");
  const [client, setClient] = useState("");
  const [showClosed, setShowClosed] = useState(false);

  useEffect(() => {
    if (params.get("new") === "1") {
      setDefaultClient(params.get("client") ?? "");
      setFormOpen(true);
      const next = new URLSearchParams(params);
      next.delete("new");
      next.delete("client");
      // Not router.replace: right after a navigation it can stall Next's router queue.
      window.history.replaceState(null, "", `${pathname}${next.size ? `?${next}` : ""}`);
    }
  }, [params, pathname]);

  const shownStatuses = statuses.filter((s) => showClosed || !s.isClosed);
  const filtered = useMemo(
    () =>
      projects.filter((p) => (!client || p.clientId === client) && (showClosed || !p.statusClosed)),
    [projects, client, showClosed],
  );

  const setView = (v: View) => {
    const next = new URLSearchParams(params);
    if (v === "board") next.delete("view");
    else next.set("view", v);
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  const views: [View, string, typeof Kanban][] = [
    ["board", t.board, Kanban],
    ["list", t.list, List],
    ["personal", messages.tasks.personal, ListTodo],
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-semibold tracking-tight">{t.title}</h1>
        <div className="bg-muted inline-flex rounded-lg p-1" role="group">
          {views.map(([v, label, Icon]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-sm font-medium",
                view === v ? "bg-background shadow-sm" : "text-muted-foreground",
              )}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
        {view === "personal" ? (
          <Button onClick={() => setTaskOpen(true)}>
            <Plus /> {messages.tasks.add}
          </Button>
        ) : (
          <Button
            onClick={() => {
              setDefaultClient("");
              setFormOpen(true);
            }}
          >
            <Plus /> {t.add}
          </Button>
        )}
      </div>

      {view === "personal" ? (
        personal.length ? (
          <TaskList tasks={personal} projects={projectOptions} sortable showProject={false} />
        ) : (
          <EmptyBox
            icon={ListTodo}
            title={messages.empty.myDay.title}
            body={messages.empty.myDay.body}
            cta={messages.empty.myDay.cta}
            onClick={() => setTaskOpen(true)}
          />
        )
      ) : projects.length === 0 ? (
        <EmptyBox
          icon={FolderKanban}
          title={messages.empty.projects.title}
          body={messages.empty.projects.body}
          cta={messages.empty.projects.cta}
          onClick={() => setFormOpen(true)}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              className="h-8 w-auto"
              value={client}
              onChange={(e) => setClient(e.target.value)}
              aria-label={t.fields.clientId}
            >
              <option value="">{t.allClients}</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
            <label className="text-muted-foreground inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="accent-primary size-4"
                checked={showClosed}
                onChange={(e) => setShowClosed(e.target.checked)}
              />
              {t.showClosed}
            </label>
            <span className="text-muted-foreground ml-auto text-xs">
              {fill(t.count, { n: filtered.length })}
            </span>
          </div>
          {view === "board" ? (
            <ProjectBoard projects={filtered} statuses={shownStatuses} />
          ) : filtered.length ? (
            <ProjectSummaryList projects={filtered} showClient />
          ) : (
            <p className="text-muted-foreground rounded-xl border border-dashed p-8 text-center text-sm">
              {t.noMatches}
            </p>
          )}
        </>
      )}

      <ProjectFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        project={null}
        clients={clients}
        statuses={statuses}
        defaultClientId={defaultClient}
        onSaved={(id) => router.push(`/projects/${id}`)}
      />
      <TaskFormDialog
        open={taskOpen}
        onOpenChange={setTaskOpen}
        task={null}
        projects={projectOptions}
      />
    </div>
  );
}

function EmptyBox({
  icon: Icon,
  title,
  body,
  cta,
  onClick,
}: {
  icon: typeof Plus;
  title: string;
  body: string;
  cta: string;
  onClick: () => void;
}) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-16 text-center">
      <Icon className="text-muted-foreground mb-3 size-8" aria-hidden />
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-muted-foreground mt-1 max-w-sm text-sm">{body}</p>
      <Button className="mt-6" onClick={onClick}>
        {cta}
      </Button>
    </div>
  );
}
