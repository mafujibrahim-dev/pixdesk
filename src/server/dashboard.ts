import "server-only";
import { type Stage } from "@/config/stages";
import type { Currency } from "@/lib/money";
import { localDayBounds, todayKey } from "@/lib/time";
import { listClients, type ClientRow } from "./clients";
import { listProjects } from "./projects";
import { listActivity } from "./related";
import { myDayTasks, upcomingTasks, type TaskRow } from "./tasks";

const OPEN_STAGES: Stage[] = ["new_lead", "opportunity", "proposal_sent"];

/** Clients (not lost) whose follow-up falls before the end of today (Dhaka). */
export function followUpsDue(clients: ClientRow[], now = new Date()) {
  const { end } = localDayBounds(now);
  return clients
    .filter((c) => c.stage !== "lost" && c.nextFollowUpAt && c.nextFollowUpAt < end)
    .sort((a, b) => a.nextFollowUpAt!.getTime() - b.nextFollowUpAt!.getTime());
}

export type MyDay = {
  overdue: TaskRow[];
  today: TaskRow[];
  pinned: TaskRow[];
  done: TaskRow[];
  upcoming: TaskRow[];
  followUps: ClientRow[];
};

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

export async function loadMyDay(ownerId: string, now = new Date()): Promise<MyDay> {
  const [tasks, upcoming, clients] = await Promise.all([
    myDayTasks(ownerId, now),
    upcomingTasks(ownerId, 7, now),
    listClients(ownerId),
  ]);
  return { ...splitMyDay(tasks, now), upcoming, followUps: followUpsDue(clients, now) };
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

export async function loadDashboard(ownerId: string, now = new Date()) {
  const [clients, projects, tasks, activity] = await Promise.all([
    listClients(ownerId),
    listProjects(ownerId),
    myDayTasks(ownerId, now),
    listActivity(ownerId, { limit: 12 }),
  ]);
  const day = splitMyDay(tasks, now);
  const in14 = todayKey(new Date(now.getTime() + 14 * 86_400_000));
  const openProjects = projects.filter((p) => !p.statusClosed);
  return {
    hasClients: clients.length > 0,
    kpis: {
      openLeads: clients.filter((c) => OPEN_STAGES.includes(c.stage)).length,
      wonClients: clients.filter((c) => c.stage === "won").length,
      activeProjects: openProjects.length,
      dueToday: day.today.length,
      overdue: day.overdue.length,
    },
    day,
    followUps: followUpsDue(clients, now),
    pipeline: pipeline(clients),
    deadlines: openProjects
      .filter((p) => p.deadline && p.deadline <= in14)
      .sort((a, b) => a.deadline!.localeCompare(b.deadline!)),
    activity,
  };
}
