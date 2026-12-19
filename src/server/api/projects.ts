import "server-only";
import { apiInstant, apiMoney } from "@/lib/api-format";
import { minorToInput } from "@/lib/money";
import { projectInput, type ProjectInput } from "@/lib/validation/project";
import { apiProjectCreate, apiProjectPatch, type ApiProjectPatch } from "@/lib/validation/api";
import { notificationsStale, db } from "../core";
import { getProject, listProjects, saveProject, statusOptions, type ProjectRow } from "../projects";
import { softDelete } from "../trash";
import { ApiError, blank, check, notFound, pick, type ApiContext } from "./http";
import { listPage, uuidParam, uuidQuery } from "./list";

export function projectOut(p: ProjectRow) {
  return {
    id: p.id,
    clientId: p.clientId,
    clientName: p.clientName,
    title: p.title,
    serviceType: p.serviceType,
    pricingType: p.pricingType,
    currency: p.currency,
    value: apiMoney(p.valueMinor, p.currency),
    hourlyRate: apiMoney(p.hourlyRateMinor, p.currency),
    extraRevisionPrice: apiMoney(p.extraRevisionPriceMinor, p.currency),
    statusId: p.statusId,
    status: p.statusName,
    closed: p.statusClosed,
    startDate: p.startDate,
    deadline: p.deadline,
    paymentDueDate: p.paymentDueDate,
    revisionsIncluded: p.revisionsIncluded,
    description: p.description,
    sourcePlatform: p.sourcePlatform,
    progress: p.progress,
    createdAt: apiInstant(p.createdAt),
  };
}

export async function listProjectsApi(ctx: ApiContext) {
  const clientId = uuidQuery(ctx, "clientId");
  const status = ctx.query.get("status")?.trim().toLowerCase();
  const open = ctx.query.get("open");
  if (open !== null && open !== "true" && open !== "false")
    throw new ApiError(422, "invalid", "Not valid", { open: "true or false" });
  const rows = (await listProjects(ctx.ownerId, { clientId }))
    .filter((p) => !status || p.statusName?.toLowerCase() === status)
    .filter((p) => open === null || p.statusClosed === (open === "false"))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return listPage(ctx, rows, projectOut);
}

export async function getProjectApi(ctx: ApiContext) {
  const row = await getProject(ctx.ownerId, uuidParam(ctx, "id"));
  if (!row) throw notFound();
  return projectOut(row);
}

function formOf(p: ProjectRow): ProjectInput {
  return {
    id: p.id,
    clientId: p.clientId,
    title: p.title,
    serviceType: p.serviceType ?? "",
    pricingType: p.pricingType,
    value: minorToInput(p.valueMinor, p.currency),
    hourlyRate: minorToInput(p.hourlyRateMinor, p.currency),
    currency: p.currency,
    statusId: p.statusId ?? "",
    startDate: p.startDate ?? "",
    deadline: p.deadline ?? "",
    paymentDueDate: p.paymentDueDate ?? "",
    revisionsIncluded: p.revisionsIncluded,
    extraRevisionPrice: minorToInput(p.extraRevisionPriceMinor, p.currency),
    description: p.description ?? "",
    sourcePlatform: p.sourcePlatform ?? "",
    templateId: "",
  };
}

async function statusIdFor(ctx: ApiContext, v: ApiProjectPatch, current: string) {
  if (v.statusId !== undefined) return blank(v.statusId);
  if (v.status === undefined) return current;
  if (!v.status) return "";
  const options = await statusOptions(ctx.ownerId);
  const match = options.find((o) => o.name.toLowerCase() === v.status!.toLowerCase());
  if (!match)
    throw new ApiError(422, "invalid", "Unknown status", {
      status: `One of: ${options.map((o) => o.name).join(", ")}`,
    });
  return match.id;
}

async function merge(
  ctx: ApiContext,
  base: ProjectInput,
  v: ApiProjectPatch & { templateId?: string },
) {
  return {
    ...base,
    clientId: pick(v, "clientId", base.clientId, (x) => x),
    title: pick(v, "title", base.title, (x) => x),
    serviceType: pick(v, "serviceType", base.serviceType, blank),
    pricingType: pick(v, "pricingType", base.pricingType, (x) => x),
    currency: pick(v, "currency", base.currency, (x) => x),
    value: pick(v, "value", base.value, blank),
    hourlyRate: pick(v, "hourlyRate", base.hourlyRate, blank),
    extraRevisionPrice: pick(v, "extraRevisionPrice", base.extraRevisionPrice, blank),
    statusId: await statusIdFor(ctx, v, base.statusId ?? ""),
    startDate: pick(v, "startDate", base.startDate, blank),
    deadline: pick(v, "deadline", base.deadline, blank),
    paymentDueDate: pick(v, "paymentDueDate", base.paymentDueDate, blank),
    revisionsIncluded: pick(v, "revisionsIncluded", base.revisionsIncluded, (x) => x),
    description: pick(v, "description", base.description, blank),
    sourcePlatform: pick(v, "sourcePlatform", base.sourcePlatform, blank),
    templateId: v.templateId ?? "",
  } satisfies ProjectInput;
}

async function save(ctx: ApiContext, input: ProjectInput) {
  const id = await saveProject(ctx.ownerId, check(projectInput, input));
  await notificationsStale(db, ctx.ownerId);
  return projectOut((await getProject(ctx.ownerId, id))!);
}

export async function createProjectApi(ctx: ApiContext) {
  const v = check(apiProjectCreate, ctx.body);
  const base: ProjectInput = { clientId: v.clientId, title: v.title };
  // A new project starts "Not started" unless told otherwise (like the form).
  if (v.status === undefined && v.statusId === undefined) {
    const first = (await statusOptions(ctx.ownerId)).find((x) => !x.isClosed);
    base.statusId = first?.id ?? "";
  }
  return { status: 201, data: await save(ctx, await merge(ctx, base, v)) };
}

export async function updateProjectApi(ctx: ApiContext) {
  const current = await getProject(ctx.ownerId, uuidParam(ctx, "id"));
  if (!current) throw notFound();
  return save(ctx, await merge(ctx, formOf(current), check(apiProjectPatch, ctx.body)));
}

export async function deleteProjectApi(ctx: ApiContext) {
  const id = uuidParam(ctx, "id");
  if (!(await getProject(ctx.ownerId, id))) throw notFound();
  await softDelete(ctx.ownerId, "project", id);
  return { id, deleted: true, inTrash: true };
}
