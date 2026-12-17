import type { Stage } from "@/config/stages";
import type { Currency } from "@/lib/money";
import { localDayBounds, todayKey } from "@/lib/time";
import type { ClientRow } from "@/server/clients";
import type { TaskRow } from "@/server/tasks";

/* Pure helpers behind My Day, the dashboard and reminders (no database here, so they're unit-tested). */

export const OPEN_STAGES: Stage[] = ["new_lead", "opportunity", "proposal_sent"];

/** Quick-add due time: 17:00 today (Dhaka), or 23:59 once it's past 17:00, so it isn't born overdue. */
export function quickDue(now = new Date()): Date {
  const { start } = localDayBounds(now);
  const five = new Date(start.getTime() + 17 * 3_600_000);
  return now < five ? five : new Date(start.getTime() + (24 * 60 - 1) * 60_000);
}

/** Clients (not lost) whose follow-up falls before the end of today (Dhaka). */
export function followUpsDue(clients: ClientRow[], now = new Date()) {
  const { end } = localDayBounds(now);
  return clients
    .filter((c) => c.stage !== "lost" && c.nextFollowUpAt && c.nextFollowUpAt < end)
    .sort((a, b) => a.nextFollowUpAt!.getTime() - b.nextFollowUpAt!.getTime());
}

/** Splits today's tasks into sections. A task shows once: overdue > due today > pinned. */
export function splitMyDay(tasks: TaskRow[], now = new Date()) {
  const today = todayKey(now);
  const { start, end } = localDayBounds(now);
  const out = {
    overdue: [] as TaskRow[],
    today: [] as TaskRow[],
    pinned: [] as TaskRow[],
    done: [] as TaskRow[],
  };
  for (const task of tasks) {
    if (task.status === "done") out.done.push(task);
    else if (task.dueAt && task.dueAt < start) out.overdue.push(task);
    else if (task.dueAt && task.dueAt < end) out.today.push(task);
    else if (task.myDayOn === today) out.pinned.push(task);
  }
  const byDue = (a: TaskRow, b: TaskRow) => (a.dueAt?.getTime() ?? 0) - (b.dueAt?.getTime() ?? 0);
  out.overdue.sort(byDue);
  out.today.sort(byDue);
  return out;
}

export type PipelineRow = {
  stage: Stage;
  count: number;
  totals: { currency: Currency; minor: string }[];
};

/** Expected value per open stage, summed per currency (never converted: FX is Phase 2). */
export function pipeline(clients: ClientRow[]): PipelineRow[] {
  return OPEN_STAGES.map((stage) => {
    const inStage = clients.filter((c) => c.stage === stage);
    const sums = new Map<Currency, bigint>();
    for (const c of inStage) {
      if (!c.expectedMinor || !c.expectedCurrency) continue;
      sums.set(c.expectedCurrency, (sums.get(c.expectedCurrency) ?? 0n) + BigInt(c.expectedMinor));
    }
    return {
      stage,
      count: inStage.length,
      totals: [...sums].map(([currency, minor]) => ({ currency, minor: minor.toString() })),
    };
  });
}
