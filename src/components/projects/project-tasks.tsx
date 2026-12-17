"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { TaskFormDialog, type ProjectOption } from "@/components/tasks/task-form";
import { TaskList } from "@/components/tasks/task-list";
import type { ChecklistItem } from "@/components/tasks/checklist";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";
import type { TaskRow } from "@/server/tasks";

export function ProjectTasks({
  projectId,
  tasks,
  checklists,
  projects,
}: {
  projectId: string;
  tasks: TaskRow[];
  checklists: Record<string, ChecklistItem[]>;
  projects: ProjectOption[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setOpen(true)}>
          <Plus /> {messages.tasks.add}
        </Button>
      </div>
      {tasks.length ? (
        <TaskList
          tasks={tasks}
          projects={projects}
          checklists={checklists}
          sortable
          showProject={false}
          defaultProjectId={projectId}
        />
      ) : (
        <div className="rounded-lg border border-dashed p-6 text-center text-sm">
          <p className="text-muted-foreground">{messages.projects.noTasks}</p>
          <Button size="sm" className="mt-3" onClick={() => setOpen(true)}>
            {messages.tasks.add}
          </Button>
        </div>
      )}
      <TaskFormDialog
        open={open}
        onOpenChange={setOpen}
        task={null}
        projects={projects}
        defaultProjectId={projectId}
      />
    </div>
  );
}
