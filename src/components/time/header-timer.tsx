"use client";

import { AlertTriangle, Clock, Square, Timer } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { TOGGLE_TIMER } from "@/components/shell/shell-events";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Field, Select } from "@/components/ui/misc";
import { toLocalInput } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { formatClock, LONG_RUNNING_SECONDS } from "@/lib/timekeeping";
import { cn } from "@/lib/utils";
import { timeTargetsAction } from "@/server/actions/time";
import type { RunningTimer, TimeTargets } from "@/server/time";
import { publishTimer, startTimerOn, stopRunningTimer, useElapsed } from "./timer-store";

const t = messages.time;

/** What a running timer is on: "Task · Project", or "No project". */
export function timerLabel(r: Pick<RunningTimer, "taskTitle" | "projectTitle" | "note">) {
  return [r.taskTitle, r.projectTitle].filter(Boolean).join(" · ") || r.note || t.personal;
}

/** Header timer: start (with a picker), the running clock, stop, and "Stop at…". */
export function HeaderTimer({ running }: { running: RunningTimer | null }) {
  const [startOpen, setStartOpen] = useState(false);
  const [stopAtOpen, setStopAtOpen] = useState(false);
  const [pending, start] = useTransition();
  const elapsed = useElapsed(running?.startedAt ?? null);
  const long = elapsed > LONG_RUNNING_SECONDS;

  useEffect(() => publishTimer(running), [running]);

  // "S" anywhere: stop the running timer, or open the start dialog.
  useEffect(() => {
    const onToggle = () => {
      if (running) start(async () => void (await stopRunningTimer()));
      else setStartOpen(true);
    };
    window.addEventListener(TOGGLE_TIMER, onToggle);
    return () => window.removeEventListener(TOGGLE_TIMER, onToggle);
  }, [running]);

  if (!running) {
    return (
      <>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setStartOpen(true)}
          className="text-muted-foreground"
          aria-keyshortcuts="s"
        >
          <Timer /> <span className="hidden md:inline">{t.start}</span>
        </Button>
        <StartTimerDialog open={startOpen} onOpenChange={setStartOpen} />
      </>
    );
  }

  const label = timerLabel(running);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className={cn("max-w-64 gap-2 font-mono tabular-nums", long && "border-amber-500")}
            aria-label={fill(t.running, { label })}
          >
            {long ? (
              <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400" />
            ) : (
              <span className="bg-primary size-2 shrink-0 animate-pulse rounded-full" aria-hidden />
            )}
            {formatClock(elapsed)}
            <span className="hidden truncate font-sans lg:inline">{label}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel className="font-normal">
            <span className="block truncate font-medium">{label}</span>
            {long ? (
              <span className="mt-1 block text-xs text-amber-700 dark:text-amber-400">
                {t.longRunning}
              </span>
            ) : null}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={pending}
            onSelect={() => start(async () => void (await stopRunningTimer()))}
          >
            <Square /> {t.stop}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setStopAtOpen(true)}>
            <Clock /> {t.stopAt}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setStartOpen(true)}>
            <Timer /> {t.startTitle}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href="/time">{t.openPage}</Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <StartTimerDialog open={startOpen} onOpenChange={setStartOpen} />
      <StopAtDialog open={stopAtOpen} onOpenChange={setStopAtOpen} startedAt={running.startedAt} />
    </>
  );
}

function StartTimerDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [targets, setTargets] = useState<TimeTargets | null>(null);
  const [projectId, setProjectId] = useState("");
  const [taskId, setTaskId] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!open) return;
    setProjectId("");
    setTaskId("");
    setNote("");
    let live = true;
    void timeTargetsAction().then((r) => live && r.ok && setTargets(r.data));
    return () => {
      live = false;
    };
  }, [open]);

  const tasks = (targets?.tasks ?? []).filter((x) => (x.projectId ?? "") === projectId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              if (await startTimerOn({ projectId, taskId, note })) onOpenChange(false);
            });
          }}
          className="grid gap-4"
        >
          <DialogHeader>
            <DialogTitle>{t.startTitle}</DialogTitle>
            <DialogDescription>{t.startHint}</DialogDescription>
          </DialogHeader>
          <Field label={t.fields.project} htmlFor="timer-project">
            <Select
              id="timer-project"
              value={projectId}
              disabled={!targets}
              onChange={(e) => {
                setProjectId(e.target.value);
                setTaskId("");
              }}
            >
              <option value="">{t.personal}</option>
              {targets?.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} · {p.clientName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.fields.task} htmlFor="timer-task">
            <Select
              id="timer-task"
              value={taskId}
              disabled={!targets}
              onChange={(e) => setTaskId(e.target.value)}
            >
              <option value="">{t.noTask}</option>
              {tasks.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t.fields.note} htmlFor="timer-note">
            <Input
              id="timer-note"
              value={note}
              maxLength={300}
              placeholder={t.fields.notePlaceholder}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {messages.common.cancel}
            </Button>
            <Button type="submit" disabled={pending || !targets}>
              <Timer /> {t.start}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function StopAtDialog({
  open,
  onOpenChange,
  startedAt,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  startedAt: string;
}) {
  const [value, setValue] = useState("");
  const [pending, start] = useTransition();
  useEffect(() => {
    if (open) setValue(toLocalInput(new Date()));
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              if (await stopRunningTimer(value)) onOpenChange(false);
            });
          }}
          className="grid gap-4"
        >
          <DialogHeader>
            <DialogTitle>{t.stopAtTitle}</DialogTitle>
            <DialogDescription>{t.stopAtHint}</DialogDescription>
          </DialogHeader>
          <Field label={t.fields.endAt} htmlFor="timer-end-at">
            <Input
              id="timer-end-at"
              type="datetime-local"
              value={value}
              min={toLocalInput(new Date(startedAt))}
              max={toLocalInput(new Date())}
              onChange={(e) => setValue(e.target.value)}
              required
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {messages.common.cancel}
            </Button>
            <Button type="submit" disabled={pending || !value}>
              <Square /> {t.stop}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
