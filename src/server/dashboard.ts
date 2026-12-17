import "server-only";
import { followUpsDue, OPEN_STAGES, pipeline, splitMyDay } from "@/lib/day";
import { todayKey } from "@/lib/time";
import { listClients, type ClientRow } from "./clients";
import { listProjects } from "./projects";
import { listActivity } from "./related";
import { myDayTasks, upcomingTasks, type TaskRow } from "./tasks";

export type MyDay = {
  overdue: TaskRow[];
  today: TaskRow[];
  pinned: TaskRow[];
  done: TaskRow[];
  upcoming: TaskRow[];
  followUps: ClientRow[];
};

export async function loadMyDay(ownerId: string, now = new Date()): Promise<MyDay> {
  const [tasks, upcoming, clients] = await Promise.all([
    myDayTasks(ownerId, now),
    upcomingTasks(ownerId, 7, now),
    listClients(ownerId),
  ]);
  return { ...splitMyDay(tasks, now), upcoming, followUps: followUpsDue(clients, now) };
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
