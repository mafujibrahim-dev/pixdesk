import "server-only";
import { STAGES } from "@/config/stages";
import { apiInstant, apiMoney, parseApiInstant } from "@/lib/api-format";
import { toLocalInput } from "@/lib/format";
import { minorToInput, type Currency } from "@/lib/money";
import { clientInput, type ClientInput } from "@/lib/validation/client";
import {
  apiClientCreate,
  apiClientPatch,
  type ApiClientCreate,
  type ApiClientPatch,
} from "@/lib/validation/api";
import { getClient, leadSourceOptions, listClients, saveClient, type ClientRow } from "../clients";
import { softDelete } from "../trash";
import { ApiError, blank, check, notFound, pick, type ApiContext } from "./http";
import { listPage, uuidParam } from "./list";

export function clientOut(c: ClientRow) {
  return {
    id: c.id,
    name: c.name,
    company: c.company,
    website: c.website,
    email: c.email,
    phone: c.phone,
    country: c.country,
    timezone: c.timezone,
    leadSourceId: c.leadSourceId,
    leadSource: c.leadSource,
    stage: c.stage,
    lostReason: c.lostReason,
    expectedValue: c.expectedCurrency ? apiMoney(c.expectedMinor, c.expectedCurrency) : null,
    nextFollowUpAt: apiInstant(c.nextFollowUpAt),
    tags: c.tags,
    activeProjects: c.activeProjects,
    createdAt: apiInstant(c.createdAt),
  };
}

export async function listClientsApi(ctx: ApiContext) {
  const stage = ctx.query.get("stage");
  if (stage && !(STAGES as readonly string[]).includes(stage))
    throw new ApiError(422, "invalid", "Unknown stage", { stage: `One of: ${STAGES.join(", ")}` });
  const q = ctx.query.get("q")?.trim().toLowerCase();
  // Phone matching only for queries that look like a phone number (6+ digits).
  const digits = q?.replace(/\D/g, "") ?? "";
  const tag = ctx.query.get("tag")?.trim().toLowerCase();
  const rows = (await listClients(ctx.ownerId))
    .filter((c) => !stage || c.stage === stage)
    .filter((c) => !tag || c.tags.some((t) => t.toLowerCase() === tag))
    .filter(
      (c) =>
        !q ||
        [c.name, c.company, c.email].some((x) => x?.toLowerCase().includes(q)) ||
        (digits.length >= 6 && Boolean(c.phone?.replace(/\D/g, "").includes(digits))),
    )
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return listPage(ctx, rows, clientOut);
}

export async function getClientApi(ctx: ApiContext) {
  const row = await getClient(ctx.ownerId, uuidParam(ctx, "id"));
  if (!row) throw notFound();
  return clientOut(row);
}

/** The form input for an existing client, so a PATCH changes only what it names. */
function formOf(c: ClientRow): ClientInput {
  return {
    id: c.id,
    name: c.name,
    company: c.company ?? "",
    website: c.website ?? "",
    email: c.email ?? "",
    phone: c.phone ?? "",
    phonePick: "",
    country: c.country ?? "",
    timezone: c.timezone ?? "",
    leadSourceId: c.leadSourceId ?? "",
    stage: c.stage,
    lostReason: c.lostReason ?? "",
    expectedValue: c.expectedCurrency ? minorToInput(c.expectedMinor, c.expectedCurrency) : "",
    expectedCurrency: (c.expectedCurrency ?? "USD") as Currency,
    nextFollowUpAt: toLocalInput(c.nextFollowUpAt),
    tags: c.tags.join(", "),
    confirmDuplicates: true,
  };
}

const EMPTY: ClientInput = {
  name: "",
  stage: "new_lead",
  expectedCurrency: "USD",
  confirmDuplicates: false,
};

async function leadSourceIdFor(ctx: ApiContext, v: ApiClientPatch, current: string) {
  if (v.leadSourceId !== undefined) return blank(v.leadSourceId);
  if (v.leadSource === undefined) return current;
  if (v.leadSource === null || v.leadSource === "") return "";
  const sources = await leadSourceOptions(ctx.ownerId);
  const match = sources.find((s) => s.name.toLowerCase() === v.leadSource!.toLowerCase());
  if (!match)
    throw new ApiError(422, "invalid", "Unknown lead source", {
      leadSource: `One of: ${sources.map((s) => s.name).join(", ")}`,
    });
  return match.id;
}

function followUpInput(v: string | null) {
  if (!v) return "";
  const at = parseApiInstant(v, "10:00");
  if (!at)
    throw new ApiError(422, "invalid", "Some fields are not valid", { nextFollowUpAt: DATE_HINT });
  return toLocalInput(at);
}

export const DATE_HINT = 'Use an ISO date-time, "YYYY-MM-DDTHH:mm" (Dhaka time) or "YYYY-MM-DD"';

async function merge(ctx: ApiContext, base: ClientInput, v: ApiClientPatch): Promise<ClientInput> {
  const identityChanged = ["name", "email", "phone", "company"].some((k) => k in v);
  return {
    ...base,
    name: pick(v, "name", base.name, (x) => x),
    company: pick(v, "company", base.company, blank),
    website: pick(v, "website", base.website, blank),
    email: pick(v, "email", base.email, blank),
    phone: pick(v, "phone", base.phone, blank),
    country: pick(v, "country", base.country, (x) => blank(x).toUpperCase()),
    timezone: pick(v, "timezone", base.timezone, blank),
    leadSourceId: await leadSourceIdFor(ctx, v, base.leadSourceId ?? ""),
    stage: pick(v, "stage", base.stage, (x) => x),
    lostReason: pick(v, "lostReason", base.lostReason, blank),
    expectedValue: pick(v, "expectedValue", base.expectedValue, (x) => x?.amount ?? ""),
    expectedCurrency: pick(v, "expectedValue", base.expectedCurrency, (x) => x?.currency ?? "USD"),
    nextFollowUpAt: pick(v, "nextFollowUpAt", base.nextFollowUpAt, followUpInput),
    tags: pick(v, "tags", base.tags, (x) => x.join(", ")),
    // Duplicates are checked when a new client is made or its identity changes.
    confirmDuplicates: v.allowDuplicate ?? (base.id ? !identityChanged : false),
  };
}

async function save(ctx: ApiContext, input: ClientInput) {
  const form = check(clientInput, input);
  const res = await saveClient(ctx.ownerId, form);
  if (!res.saved) {
    throw new ApiError(
      409,
      "duplicate",
      "A client with the same email, phone or company already exists. Send allowDuplicate: true to save anyway.",
      undefined,
      { matches: res.duplicates.map((d) => ({ id: d.id, name: d.name, reasons: d.reasons })) },
    );
  }
  const row = await getClient(ctx.ownerId, res.id);
  return clientOut(row!);
}

export async function createClientApi(ctx: ApiContext) {
  const v: ApiClientCreate = check(apiClientCreate, ctx.body);
  return { status: 201, data: await save(ctx, await merge(ctx, EMPTY, v)) };
}

export async function updateClientApi(ctx: ApiContext) {
  const current = await getClient(ctx.ownerId, uuidParam(ctx, "id"));
  if (!current) throw notFound();
  const v = check(apiClientPatch, ctx.body);
  return save(ctx, await merge(ctx, formOf(current), v));
}

export async function deleteClientApi(ctx: ApiContext) {
  const id = uuidParam(ctx, "id");
  if (!(await getClient(ctx.ownerId, id))) throw notFound();
  await softDelete(ctx.ownerId, "client", id);
  return { id, deleted: true, inTrash: true };
}
