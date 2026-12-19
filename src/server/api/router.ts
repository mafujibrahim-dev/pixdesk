import "server-only";
import { revalidatePath } from "next/cache";
import { bearerKey, hasScope } from "@/lib/api-keys";
import { API_ROUTES, matchRoute, routeKey } from "@/lib/api-routes";
import { publicEnv as env } from "@/lib/env";
import { messages } from "@/lib/i18n";
import { createRateLimiter } from "@/lib/rate-limit";
import { authenticateApiKey } from "../api-keys";
import { withSource } from "../context";
import { kickWebhooks, UserError } from "../core";
import {
  createClientApi,
  deleteClientApi,
  getClientApi,
  listClientsApi,
  updateClientApi,
} from "./clients";
import { ApiError, errorResponse, jsonResponse, type ApiContext } from "./http";
import {
  createInvoiceApi,
  getInvoiceApi,
  invoicePdfApi,
  listInvoicesApi,
  sendInvoiceApi,
  voidInvoiceApi,
} from "./invoices";
import { createPaymentApi, deletePaymentApi, getPaymentApi, listPaymentsApi } from "./payments";
import {
  createProjectApi,
  deleteProjectApi,
  getProjectApi,
  listProjectsApi,
  updateProjectApi,
} from "./projects";
import { createTaskApi, deleteTaskApi, getTaskApi, listTasksApi, updateTaskApi } from "./tasks";

type Handler = (ctx: ApiContext) => Promise<unknown>;

/** A handler for every route in API_ROUTES (a unit test checks none is missing). */
export const HANDLERS: Record<string, Handler> = {
  "GET /me": async (ctx) => ({ name: ctx.caller.name, scopes: ctx.caller.scopes }),
  "GET /clients": listClientsApi,
  "POST /clients": createClientApi,
  "GET /clients/:id": getClientApi,
  "PATCH /clients/:id": updateClientApi,
  "DELETE /clients/:id": deleteClientApi,
  "GET /projects": listProjectsApi,
  "POST /projects": createProjectApi,
  "GET /projects/:id": getProjectApi,
  "PATCH /projects/:id": updateProjectApi,
  "DELETE /projects/:id": deleteProjectApi,
  "GET /tasks": listTasksApi,
  "POST /tasks": createTaskApi,
  "GET /tasks/:id": getTaskApi,
  "PATCH /tasks/:id": updateTaskApi,
  "DELETE /tasks/:id": deleteTaskApi,
  "GET /payments": listPaymentsApi,
  "POST /payments": createPaymentApi,
  "GET /payments/:id": getPaymentApi,
  "DELETE /payments/:id": deletePaymentApi,
  "GET /invoices": listInvoicesApi,
  "POST /invoices": createInvoiceApi,
  "GET /invoices/:id": getInvoiceApi,
  "POST /invoices/:id/send": sendInvoiceApi,
  "POST /invoices/:id/void": voidInvoiceApi,
  "GET /invoices/:id/pdf": invoicePdfApi,
};

/** 120 calls a minute per key; 20 failed sign-ins a minute per address. */
const perKey = createRateLimiter({ limit: 120, windowMs: 60_000 });
const badAuth = createRateLimiter({ limit: 20, windowMs: 60_000 });
const MAX_BODY = 64 * 1024;

function clientAddress(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

async function readBody(req: Request): Promise<unknown> {
  const length = Number(req.headers.get("content-length") ?? "0");
  if (length > MAX_BODY) throw new ApiError(413, "too_large", "The body is over 64 KB");
  const text = await req.text();
  if (text.length > MAX_BODY) throw new ApiError(413, "too_large", "The body is over 64 KB");
  if (!text.trim()) return {};
  if (!/json/i.test(req.headers.get("content-type") ?? "application/json"))
    throw new ApiError(415, "unsupported_media_type", "Send JSON (Content-Type: application/json)");
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "bad_json", "The body is not valid JSON");
  }
}

/** Handles one /api/v1 request: key, scope, rate limit, body, then the route's handler. */
export async function handleApi(req: Request, path: string): Promise<Response> {
  try {
    let match;
    try {
      match = matchRoute(API_ROUTES, req.method, path);
    } catch {
      match = null; // a malformed %-escape in the path
    }
    if (!match) throw new ApiError(404, "not_found", "No such endpoint");
    if ("allowed" in match) {
      return errorResponse(new ApiError(405, "method_not_allowed", "Method not allowed"), {
        Allow: match.allowed.join(", "),
      });
    }

    const address = clientAddress(req);
    const key = bearerKey(req.headers.get("authorization"));
    if (!key) {
      badAuth.hit(address);
      throw new ApiError(401, "unauthorized", "Send your API key: Authorization: Bearer pdk_…");
    }
    const auth = await authenticateApiKey(key);
    if (!auth.ok) {
      const limited = badAuth.hit(address);
      if (!limited.allowed) {
        return errorResponse(new ApiError(429, "rate_limited", "Too many failed attempts"), {
          "Retry-After": String(limited.retryAfterSec),
        });
      }
      const why = auth.reason === "invalid" ? "Unknown API key" : `This API key is ${auth.reason}`;
      throw new ApiError(401, "unauthorized", why);
    }
    const { caller } = auth;
    const { route, params } = match;
    if (route.scope && !hasScope(caller.scopes, route.scope.resource, route.scope.mode)) {
      throw new ApiError(
        403,
        "forbidden",
        `This key needs the ${route.scope.resource}:${route.scope.mode} scope`,
      );
    }
    const rate = perKey.hit(caller.keyId);
    if (!rate.allowed) {
      return errorResponse(new ApiError(429, "rate_limited", "Too many requests"), {
        "Retry-After": String(rate.retryAfterSec),
      });
    }

    const writes = req.method !== "GET";
    const ctx: ApiContext = {
      caller,
      ownerId: caller.ownerId,
      params,
      query: new URL(req.url).searchParams,
      body: writes ? await readBody(req) : undefined,
      origin: env.NEXT_PUBLIC_APP_URL.replace(/\/$/, ""),
    };
    const handler = HANDLERS[routeKey(route)]!;
    const out = await withSource(`API: ${caller.name}`, () => handler(ctx));
    if (writes) {
      revalidatePath("/", "layout");
      kickWebhooks();
    }
    if (out instanceof Response) return out;
    if (out && typeof out === "object" && "status" in out && "data" in out) {
      const { status, data } = out as { status: number; data: unknown };
      return jsonResponse(data, status);
    }
    return jsonResponse(out);
  } catch (err) {
    if (err instanceof ApiError) return errorResponse(err);
    if (err instanceof UserError) return errorResponse(new ApiError(422, "invalid", err.message));
    console.error("[api]", err);
    return errorResponse(new ApiError(500, "server_error", messages.errors.generic));
  }
}
