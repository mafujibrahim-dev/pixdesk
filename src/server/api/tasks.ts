import "server-only";
import { and, eq, gte, isNull, lt, type SQL } from "drizzle-orm";
import { TASK_STATUSES } from "@/config/stages";
import { apiInstant, parseApiInstant } from "@/lib/api-format";
import { toLocalInput } from "@/lib/format";
import { localDayBounds, todayKey } from "@/lib/time";
import { taskInput, type TaskInput } from "@/lib/validation/project";
import { apiTaskCreate, apiTaskPatch, type ApiTaskPatch } from "@/lib/validation/api";
import { db, notificationsStale, schema as s } from "../core";
import { listTasks, repeatOf, saveTask, type TaskRow } from "../tasks";
import { softDelete } from "../trash";
import { DATE_HINT } from "./clients";
import { ApiError, check, notFound, pick, type ApiContext } from "./http";
import { dayQuery, listPage, uuidParam, uuidQuery } from "./list";

const t = s.tasks;

export function taskOut(x: TaskRow) {
  return {
    id: x.id,
    title: x.title,
    projectId: x.projectId,
    projectTitle: x.projectTitle,
    clientId: x.clientId,
    clientName: x.clientName,
    priority: x.priority,
    status: x.status,
    dueAt: apiInstant(x.dueAt),
    myDay: x.myDayOn === todayKey(),
    repeat: repeatOf(x.recurrenceRule),
    completedAt: apiInstant(x.completedAt),
    checklist: { done: x.checklistDone, total: x.checklistTotal },
  };
}

export async function findTask(ownerId: string, id: string) {
  return (await listTasks(ownerId, eq(t.id, id)))[0] ?? null;
}

export async function listTasksApi(ctx: ApiContext) {
  const projectId = uuidQuery(ctx, "projectId");
  const clientId = uuidQuery(ctx, "clientId");
  const status = ctx.query.get("status");
  if (status && !(TASK_STATUSES as readonly string[]).includes(status))
    throw new ApiError(422, "invalid", "Unknown status", {
      status: `One of: ${TASK_STATUSES.join(", ")}`,
    });
  const personal = ctx.query.get("personal") === "true";
  const dueFrom = dayQuery(ctx, "dueFrom");
  const dueTo = dayQuery(ctx, "dueTo");

  const where: SQL[] = [];
  if (projectId) where.push(eq(t.projectId, projectId));
  if (personal) where.push(isNull(t.projectId));
  if (status) where.push(eq(t.status, status as TaskRow["status"]));
  // Dhaka days: from the start of dueFrom to the end of dueTo.
  if (dueFrom) where.push(gte(t.dueAt, localDayBounds(parseApiInstant(dueFrom, "12:00")!).start));
  if (dueTo) where.push(lt(t.dueAt, localDayBounds(parseApiInstant(dueTo, "12:00")!).end));

  const rows = (await listTasks(ctx.ownerId, where.length ? and(...where) : undefined))
    .filter((x) => !clientId || x.clientId === clientId)
    .sort(
      (a, b) =>
        (a.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER) -
          (b.dueAt?.getTime() ?? Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title),
    );
  return listPage(ctx, rows, taskOut);
}

export async function getTaskApi(ctx: ApiContext) {
  const row = await findTask(ctx.ownerId, uuidParam(ctx, "id"));
  if (!row) throw notFound();
  return taskOut(row);
}

function formOf(x: TaskRow): TaskInput {
  return {
    id: x.id,
    title: x.title,
    projectId: x.projectId ?? "",
    priority: x.priority,
    status: x.status,
    dueAt: toLocalInput(x.dueAt),
    repeat: repeatOf(x.recurrenceRule),
    // Keeps a pin from an earlier day as it is (saveTask only clears it when false).
    pinToday: x.myDayOn !== null,
  };
}

function dueInput(v: string | null) {
  if (!v) return "";
  const at = parseApiInstant(v);
  if (!at) throw new ApiError(422, "invalid", "Some fields are not valid", { dueAt: DATE_HINT });
  return toLocalInput(at);
}

function merge(base: TaskInput, v: ApiTaskPatch): TaskInput {
  return {
    ...base,
    title: pick(v, "title", base.title, (x) => x),
    projectId: pick(v, "projectId", base.projectId, (x) => x ?? ""),
    priority: pick(v, "priority", base.priority, (x) => x),
    status: pick(v, "status", base.status, (x) => x),
    dueAt: pick(v, "dueAt", base.dueAt, dueInput),
    repeat: pick(v, "repeat", base.repeat, (x) => x),
    pinToday: pick(v, "myDay", base.pinToday, (x) => x),
  };
}

async function save(ctx: ApiContext, input: TaskInput) {
  const id = await saveTask(ctx.ownerId, check(taskInput, input));
  await notificationsStale(db, ctx.ownerId);
  return taskOut((await findTask(ctx.ownerId, id))!);
}

export async function createTaskApi(ctx: ApiContext) {
  const v = check(apiTaskCreate, ctx.body);
  return { status: 201, data: await save(ctx, merge({ title: v.title }, v)) };
}

export async function updateTaskApi(ctx: ApiContext) {
  const current = await findTask(ctx.ownerId, uuidParam(ctx, "id"));
  if (!current) throw notFound();
  return save(ctx, merge(formOf(current), check(apiTaskPatch, ctx.body)));
}

export async function deleteTaskApi(ctx: ApiContext) {
  const id = uuidParam(ctx, "id");
  if (!(await findTask(ctx.ownerId, id))) throw notFound();
  await softDelete(ctx.ownerId, "task", id);
  await notificationsStale(db, ctx.ownerId);
  return { id, deleted: true, inTrash: true };
}
