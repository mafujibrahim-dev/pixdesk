import "server-only";
import type { z } from "zod";
import type { ApiCaller } from "../api-keys";

/** An error the API returns as { error: { code, message, fields? } }. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const notFound = () => new ApiError(404, "not_found", "Not found");

export type ApiContext = {
  caller: ApiCaller;
  ownerId: string;
  params: Record<string, string>;
  query: URLSearchParams;
  /** Parsed JSON body (POST/PATCH), or undefined. */
  body: unknown;
  /** Base URL for links in responses (e.g. the invoice PDF). */
  origin: string;
};

export function jsonResponse(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(
    JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ...headers,
      },
    },
  );
}

export function errorResponse(e: ApiError, headers: Record<string, string> = {}) {
  return jsonResponse(
    {
      error: {
        code: e.code,
        message: e.message,
        ...(e.fields ? { fields: e.fields } : {}),
        ...e.extra,
      },
    },
    e.status,
    headers,
  );
}

/** Field errors from a Zod failure, keyed by dotted path. */
export function zodFields(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const base = issue.path.join(".");
    // Unknown fields are named one by one: a typo in n8n should say which field.
    if (issue.code === "unrecognized_keys") {
      for (const k of issue.keys) fields[base ? `${base}.${k}` : k] = "Unknown field";
      continue;
    }
    const key = base || "_";
    if (!fields[key]) fields[key] = issue.message;
  }
  return fields;
}

/** Validates with `schema` or throws a 422 listing the fields. */
export function check<S extends z.ZodType>(
  schema: S,
  input: unknown,
  rename: Record<string, string> = {},
): z.output<S> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  const fields = Object.fromEntries(
    Object.entries(zodFields(parsed.error)).map(([k, v]) => [rename[k] ?? k, v]),
  );
  throw new ApiError(422, "invalid", "Some fields are not valid", fields);
}

/** "" for null/undefined (the form schemas use "" for empty). */
export const blank = (v: string | null | undefined) => v ?? "";

/** The value from the patch when the key is present (null clears), else the current one. */
export function pick<P extends object, K extends keyof P, V>(
  patch: P,
  key: K,
  current: V,
  map: (v: Exclude<P[K], undefined>) => V,
): V {
  return key in patch && patch[key] !== undefined
    ? map(patch[key] as Exclude<P[K], undefined>)
    : current;
}
