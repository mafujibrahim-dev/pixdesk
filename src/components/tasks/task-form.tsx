"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, Select } from "@/components/ui/misc";
import { PRIORITIES, TASK_STATUSES } from "@/config/stages";
import { toLocalInput } from "@/lib/format";
import { messages } from "@/lib/i18n";
import { repeatOptions, type TaskInput } from "@/lib/validation/project";
import { saveTaskAction } from "@/server/actions/work";
import type { TaskRow } from "@/server/tasks";

const t = messages.tasks;

export type ProjectOption = { id: string; title: string; clientName: string };

type State = Required<Omit<TaskInput, "id">>;

function repeatOf(rule: string | null): State["repeat"] {
  const freq = /FREQ=(\w+)/.exec(rule ?? "")?.[1]?.toLowerCase();
  return freq === "daily" || freq === "weekly" || freq === "monthly" ? freq : "none";
}

export function TaskFormDialog({
  open,
  onOpenChange,
  task,
  projects,
  defaultProjectId = "",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: TaskRow | null;
  projects: ProjectOption[];
  defaultProjectId?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open ? (
          <TaskForm
            task={task}
            projects={projects}
            defaultProjectId={defaultProjectId}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function TaskForm({
  task,
  projects,
  defaultProjectId,
  onClose,
}: {
  task: TaskRow | null;
  projects: ProjectOption[];
  defaultProjectId: string;
  onClose: () => void;
}) {
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [v, setV] = useState<State>({
    title: task?.title ?? "",
    projectId: task ? (task.projectId ?? "") : defaultProjectId,
    priority: task?.priority ?? "medium",
    status: task?.status ?? "todo",
    dueAt: toLocalInput(task?.dueAt),
    repeat: repeatOf(task?.isRecurring ? task.recurrenceRule : null),
    pinToday: Boolean(task?.myDayOn),
  });
  const set = <K extends keyof State>(k: K, value: State[K]) => {
    setV((p) => ({ ...p, [k]: value }));
    setErrors((p) => ({ ...p, [k]: "" }));
  };

  const submit = () =>
    start(async () => {
      const res = await saveTaskAction({ ...v, id: task?.id });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        toast.error(res.error);
        return;
      }
      toast.success(task ? t.updated : t.created);
      onClose();
    });

  return (
    <form
      className="grid gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>{task ? t.editTitle : t.newTitle}</DialogTitle>
        <DialogDescription className="sr-only">{task ? t.editTitle : t.newTitle}</DialogDescription>
      </DialogHeader>
      <Field label={messages.projects.fields.title} htmlFor="task-title" error={errors.title}>
        <Input
          id="task-title"
          autoFocus
          maxLength={200}
          value={v.title}
          onChange={(e) => set("title", e.target.value)}
          aria-invalid={Boolean(errors.title)}
        />
      </Field>
      <Field label={t.project} htmlFor="task-project">
        <Select
          id="task-project"
          value={v.projectId}
          onChange={(e) => set("projectId", e.target.value)}
        >
          <option value="">{t.noProject}</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title} · {p.clientName}
            </option>
          ))}
        </Select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.priority} htmlFor="task-priority">
          <Select
            id="task-priority"
            value={v.priority}
            onChange={(e) => set("priority", e.target.value as State["priority"])}
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {t.priorities[p]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t.status} htmlFor="task-status">
          <Select
            id="task-status"
            value={v.status}
            onChange={(e) => set("status", e.target.value as State["status"])}
          >
            {TASK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t.statuses[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t.due} htmlFor="task-due" error={errors.dueAt}>
          <Input
            id="task-due"
            type="datetime-local"
            value={v.dueAt}
            onChange={(e) => set("dueAt", e.target.value)}
          />
        </Field>
        <Field label={t.repeat} htmlFor="task-repeat" error={errors.repeat}>
          <Select
            id="task-repeat"
            value={v.repeat}
            onChange={(e) => set("repeat", e.target.value as State["repeat"])}
          >
            {repeatOptions.map((r) => (
              <option key={r} value={r}>
                {t.repeats[r]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="accent-primary size-4"
          checked={v.pinToday}
          onChange={(e) => set("pinToday", e.target.checked)}
        />
        {t.pinToday}
      </label>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {messages.common.cancel}
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? messages.common.saving : messages.common.save}
        </Button>
      </DialogFooter>
    </form>
  );
}
