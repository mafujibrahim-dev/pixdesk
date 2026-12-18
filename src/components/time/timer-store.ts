"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { fill, messages } from "@/lib/i18n";
import { formatDuration } from "@/lib/timekeeping";
import { startTimerAction, stopTimerAction } from "@/server/actions/time";
import type { RunningTimer } from "@/server/time";

/*
 * The header timer publishes the running timer here, so task rows anywhere on the page can show
 * ▶ / ■ without passing props through every layout.
 */
let current: RunningTimer | null = null;
const listeners = new Set<() => void>();

export function publishTimer(timer: RunningTimer | null) {
  if (current?.id === timer?.id && current?.startedAt === timer?.startedAt) return;
  current = timer;
  for (const l of listeners) l();
}

export function useRunningTimer(): RunningTimer | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => null,
  );
}

/** Seconds since `startedAt`, ticking every second. */
export function useElapsed(startedAt: string | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startedAt]);
  return startedAt ? Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000)) : 0;
}

const t = messages.time;

export async function startTimerOn(target: { projectId?: string; taskId?: string; note?: string }) {
  const res = await startTimerAction({
    projectId: target.projectId ?? "",
    taskId: target.taskId ?? "",
    note: target.note ?? "",
  });
  if (!res.ok) toast.error(res.error);
  else toast.success(t.started);
  return res.ok;
}

export async function stopRunningTimer(endAt = "") {
  const res = await stopTimerAction({ endAt });
  if (!res.ok) toast.error(res.error);
  else toast.success(fill(t.stopped, { duration: formatDuration(res.data.seconds) }));
  return res.ok;
}
