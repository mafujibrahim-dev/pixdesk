"use client";

import { Play, Square } from "lucide-react";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { fill, messages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { startTimerOn, stopRunningTimer, useRunningTimer } from "./timer-store";

const t = messages.time;

/** ▶ on a task row: starts the timer on it (stopping any other); ■ when it's the one running. */
export function TimerTaskButton({
  taskId,
  projectId,
  title,
}: {
  taskId: string;
  projectId: string | null;
  title: string;
}) {
  const running = useRunningTimer();
  const mine = running?.taskId === taskId;
  const [pending, start] = useTransition();
  return (
    <Button
      size="icon"
      variant="ghost"
      disabled={pending}
      className={cn(
        "size-7",
        mine ? "text-primary" : "opacity-60 group-hover:opacity-100 focus-visible:opacity-100",
      )}
      aria-label={`${mine ? t.stopOnTask : t.startOnTask}: ${title}`}
      title={mine ? t.stopOnTask : t.startOnTask}
      aria-pressed={mine}
      onClick={() =>
        start(async () => {
          if (mine) await stopRunningTimer();
          else await startTimerOn({ taskId, projectId: projectId ?? undefined });
        })
      }
    >
      {mine ? <Square className="size-3.5 fill-current" /> : <Play className="size-3.5" />}
      <span className="sr-only">{fill(mine ? t.running : t.start, { label: title })}</span>
    </Button>
  );
}
