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
import { formatTime } from "@/lib/format";
import { messages } from "@/lib/i18n";
import { formatDuration, parseDuration } from "@/lib/timekeeping";
import { saveTimeEntryAction } from "@/server/actions/time";
import type { TimeRow, TimeTargets } from "@/server/time";

const t = messages.time;
const f = t.fields;

export type TimeEntryDefaults = { projectId?: string; taskId?: string; day?: string };

export function TimeEntryDialog({
  open,
  onOpenChange,
  targets,
  entry,
  defaults,
  today,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targets: TimeTargets;
  entry?: TimeRow;
  defaults?: TimeEntryDefaults;
  today: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        {open ? (
          <TimeEntryForm
            targets={targets}
            entry={entry}
            defaults={defaults}
            today={today}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function TimeEntryForm({
  targets,
  entry: e,
  defaults,
  today,
  onDone,
}: {
  targets: TimeTargets;
  entry?: TimeRow;
  defaults?: TimeEntryDefaults;
  today: string;
  onDone: () => void;
}) {
  const [v, setV] = useState(() =>
    e
      ? {
          projectId: e.projectId ?? "",
          taskId: e.taskId ?? "",
          day: e.day,
          start: formatTime(new Date(e.startedAt)),
          end: e.endedAt ? formatTime(new Date(e.endedAt)) : "",
          duration: "",
          note: e.note ?? "",
          billable: e.billable,
        }
      : {
          projectId: defaults?.projectId ?? "",
          taskId: defaults?.taskId ?? "",
          day: defaults?.day ?? today,
          start: "09:00",
          end: "",
          duration: "",
          note: "",
          billable: Boolean(defaults?.projectId),
        },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) =>
    setV((s) => ({ ...s, [k]: value }));

  // An edit can point at a closed project or a done task: keep them in the lists.
  const projects = [...targets.projects];
  if (e?.projectId && !projects.some((p) => p.id === e.projectId)) {
    projects.unshift({
      id: e.projectId,
      title: e.projectTitle ?? "",
      clientName: e.clientName ?? "",
    });
  }
  const tasks = targets.tasks.filter((x) => (x.projectId ?? "") === v.projectId);
  if (e?.taskId && e.taskId === v.taskId && !tasks.some((x) => x.id === e.taskId)) {
    tasks.unshift({ id: e.taskId, title: e.taskTitle ?? "", projectId: e.projectId });
  }
  const parsed = v.end ? null : parseDuration(v.duration);

  const submit = () =>
    start(async () => {
      setErrors({});
      const res = await saveTimeEntryAction({ ...(e ? { id: e.id } : {}), ...v });
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        if (!res.fieldErrors) toast.error(res.error);
        return;
      }
      toast.success(e ? t.updated : t.created);
      onDone();
    });

  return (
    <form
      onSubmit={(ev) => {
        ev.preventDefault();
        submit();
      }}
      className="grid gap-4"
    >
      <DialogHeader>
        <DialogTitle>{e ? t.editTitle : t.newTitle}</DialogTitle>
        <DialogDescription className="sr-only">{t.newTitle}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={f.project} htmlFor="te-project" error={errors.projectId}>
          <Select
            id="te-project"
            value={v.projectId}
            onChange={(ev) => {
              const projectId = ev.target.value;
              setV((s) => ({
                ...s,
                projectId,
                taskId: "",
                billable: e ? s.billable : Boolean(projectId),
              }));
            }}
          >
            <option value="">{t.personal}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} · {p.clientName}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={f.task} htmlFor="te-task" error={errors.taskId}>
          <Select id="te-task" value={v.taskId} onChange={(ev) => set("taskId", ev.target.value)}>
            <option value="">{t.noTask}</option>
            {tasks.map((x) => (
              <option key={x.id} value={x.id}>
                {x.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={f.day} htmlFor="te-day" error={errors.day}>
          <Input
            id="te-day"
            type="date"
            max={today}
            value={v.day}
            onChange={(ev) => set("day", ev.target.value)}
            required
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={f.start} htmlFor="te-start" error={errors.start}>
            <Input
              id="te-start"
              type="time"
              value={v.start}
              onChange={(ev) => set("start", ev.target.value)}
              required
            />
          </Field>
          <Field label={f.end} htmlFor="te-end" error={errors.end}>
            <Input
              id="te-end"
              type="time"
              value={v.end}
              onChange={(ev) => set("end", ev.target.value)}
            />
          </Field>
        </div>
        {v.end ? null : (
          <Field
            label={f.duration}
            htmlFor="te-duration"
            error={errors.duration}
            hint={parsed ? formatDuration(parsed) : f.durationHint}
            className="sm:col-span-2"
          >
            <Input
              id="te-duration"
              value={v.duration}
              placeholder={f.durationPlaceholder}
              onChange={(ev) => set("duration", ev.target.value)}
              autoFocus={!e}
            />
          </Field>
        )}
        <Field label={f.note} htmlFor="te-note" className="sm:col-span-2">
          <Input
            id="te-note"
            value={v.note}
            maxLength={300}
            placeholder={f.notePlaceholder}
            onChange={(ev) => set("note", ev.target.value)}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            className="accent-primary size-4"
            checked={v.billable}
            onChange={(ev) => set("billable", ev.target.checked)}
          />
          {f.billable}
        </label>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          {messages.common.cancel}
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? messages.common.saving : messages.common.save}
        </Button>
      </DialogFooter>
    </form>
  );
}
