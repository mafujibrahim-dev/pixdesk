"use client";

import { useSyncExternalStore } from "react";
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

/** One shared clock (whole seconds) for every ticking timer on the page. */
const clockListeners = new Set<() => void>();
let clockId: ReturnType<typeof setInterval> | null = null;
function subscribeClock(l: () => void) {
  clockListeners.add(l);
  clockId ??= setInterval(() => clockListeners.forEach((f) => f()), 1000);
  return () => {
    clockListeners.delete(l);
    if (!clockListeners.size && clockId) {
      clearInterval(clockId);
      clockId = null;
    }
  };
}
const nowSeconds = () => Math.floor(Date.now() / 1000);

/**
 * Seconds since `startedAt`, ticking every second. Reads 0 while hydrating (the server's clock
 * isn't the browser's), then the real value.
 */
export function useElapsed(startedAt: string | null): number {
  const now = useSyncExternalStore(subscribeClock, nowSeconds, () => 0);
  if (!startedAt || now === 0) return 0;
  return Math.max(0, now - Math.floor(Date.parse(startedAt) / 1000));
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
