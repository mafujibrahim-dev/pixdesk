import type { Metadata } from "next";
import { Suspense } from "react";
import { ProjectsView } from "@/components/projects/projects-view";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { clientOptions } from "@/server/clients";
import { listProjects, projectOptions, statusOptions } from "@/server/projects";
import { personalTasks } from "@/server/tasks";

export const metadata: Metadata = { title: messages.projects.title };

export default async function ProjectsPage() {
  const owner = await requireOwner();
  const [projects, statuses, clients, personal, options] = await Promise.all([
    listProjects(owner.id),
    statusOptions(owner.id),
    clientOptions(owner.id),
    personalTasks(owner.id),
    projectOptions(owner.id),
  ]);
  return (
    <div className="mx-auto w-full max-w-[1400px]">
      <Suspense>
        <ProjectsView
          projects={projects}
          statuses={statuses}
          clients={clients}
          personal={personal.filter((t) => t.status !== "done")}
          projectOptions={options}
        />
      </Suspense>
    </div>
  );
}
