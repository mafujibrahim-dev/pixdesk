import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActivityFeed } from "@/components/activity-feed";
import { LinksPanel } from "@/components/links-panel";
import { ProjectHeader } from "@/components/projects/project-header";
import { ProjectTasks } from "@/components/projects/project-tasks";
import { UpdatesPanel } from "@/components/projects/updates-panel";
import { RevisionsPanel } from "@/components/projects/revisions-panel";
import { BillTimeButton, ProjectRate } from "@/components/time/project-rate";
import { ProjectTime } from "@/components/time/project-time";
import { Checklist, type ChecklistItem } from "@/components/tasks/checklist";
import { Badge } from "@/components/ui/misc";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { clientOptions } from "@/server/clients";
import { getProject, listUpdates, projectOptions, statusOptions } from "@/server/projects";
import { listActivity, listLinks } from "@/server/related";
import { checklistFor, tasksForProject } from "@/server/tasks";
import { projectHourly } from "@/server/hourly";
import { listRevisions } from "@/server/revisions";
import { projectTime, timeByProject, timeTargets } from "@/server/time";
import { todayKey } from "@/lib/time";
import { formatDuration } from "@/lib/timekeeping";

const t = messages.projects;
type Props = { params: Promise<{ id: string }> };
const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const owner = await requireOwner();
  const project = isUuid(id) ? await getProject(owner.id, id) : null;
  return { title: project?.title ?? t.title };
}

export default async function ProjectPage({ params }: Props) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const owner = await requireOwner();
  const project = await getProject(owner.id, id);
  if (!project) notFound();

  const [
    tasks,
    items,
    updates,
    links,
    activity,
    statuses,
    clients,
    options,
    time,
    timeTotals,
    targets,
  ] = await Promise.all([
    tasksForProject(owner.id, id),
    checklistFor(owner.id, id),
    listUpdates(owner.id, id),
    listLinks(owner.id, { projectId: id }),
    listActivity(owner.id, { projectId: id, limit: 50 }),
    statusOptions(owner.id),
    clientOptions(owner.id),
    projectOptions(owner.id),
    projectTime(owner.id, id),
    timeByProject(owner.id, [id]),
    timeTargets(owner.id),
  ]);
  const totals = timeTotals.get(id) ?? { total: 0, billable: 0, unbilled: 0 };
  const [hourly, revisions] = await Promise.all([
    projectHourly(owner.id, project, totals.total),
    listRevisions(owner.id, id, project.revisionsIncluded),
  ]);

  const byTask: Record<string, ChecklistItem[]> = {};
  const projectItems: ChecklistItem[] = [];
  for (const i of items) {
    if (i.taskId) (byTask[i.taskId] ??= []).push(i);
    else projectItems.push(i);
  }
  const openTasks = tasks.filter((x) => x.status !== "done").length;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <Link
        href="/projects"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="size-4" /> {t.back}
      </Link>
      <ProjectHeader
        project={project}
        statuses={statuses}
        clients={clients}
        revisionsUsed={revisions.status.used}
      />

      <Tabs defaultValue="tasks">
        <TabsList>
          <TabsTrigger value="tasks">
            {t.tasks} {openTasks ? <Badge>{openTasks}</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="checklist">
            {t.checklist}{" "}
            {projectItems.length ? (
              <Badge>
                {projectItems.filter((i) => i.done).length}/{projectItems.length}
              </Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="updates">
            {t.updates} {updates.length ? <Badge>{updates.length}</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="links">
            {t.links} {links.length ? <Badge>{links.length}</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="revisions">
            {messages.revisions.title}{" "}
            {revisions.status.used || revisions.status.included ? (
              <Badge tone={revisions.status.over ? "amber" : "default"}>
                {revisions.status.used}/{revisions.status.included}
              </Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="time">
            {messages.time.title}{" "}
            {totals.total ? <Badge>{formatDuration(totals.total)}</Badge> : null}
          </TabsTrigger>
          <TabsTrigger value="activity">{t.activity}</TabsTrigger>
        </TabsList>
        <TabsContent value="tasks">
          <ProjectTasks projectId={id} tasks={tasks} checklists={byTask} projects={options} />
        </TabsContent>
        <TabsContent value="checklist">
          <div className="rounded-lg border p-4">
            <Checklist items={projectItems} parent={{ projectId: id }} />
          </div>
        </TabsContent>
        <TabsContent value="updates">
          <UpdatesPanel projectId={id} updates={updates} today={todayKey()} />
        </TabsContent>
        <TabsContent value="links">
          <LinksPanel parent={{ projectId: id }} links={links} />
        </TabsContent>
        <TabsContent value="revisions">
          <RevisionsPanel
            project={project}
            revisions={revisions.list}
            status={revisions.status}
            today={todayKey()}
          />
        </TabsContent>
        <TabsContent value="time">
          <ProjectTime
            projectId={id}
            entries={time}
            targets={targets}
            totals={totals}
            today={todayKey()}
            summary={
              <ProjectRate
                hourly={hourly}
                currency={project.currency}
                value={project.valueMinor}
                totalSeconds={totals.total}
              />
            }
            actions={
              <BillTimeButton
                projectId={id}
                clientName={project.clientName}
                currency={project.currency}
                unbilledSeconds={totals.unbilled}
                defaultRate={project.hourlyRateMinor}
              />
            }
          />
        </TabsContent>
        <TabsContent value="activity">
          <ActivityFeed items={activity} empty={messages.clientPage.noActivity} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
