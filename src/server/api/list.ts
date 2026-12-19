import "server-only";
import { decodeCursor, pageLimit, paginate, parseApiDay } from "@/lib/api-format";
import { ApiError, notFound, type ApiContext } from "./http";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A path id; anything that isn't a uuid is simply not found. */
export function uuidParam(ctx: ApiContext, name: string): string {
  const v = ctx.params[name] ?? "";
  if (!UUID.test(v)) throw notFound();
  return v.toLowerCase();
}

/** An optional uuid filter from the query string. */
export function uuidQuery(ctx: ApiContext, name: string): string | undefined {
  const v = ctx.query.get(name);
  if (v === null || v === "") return undefined;
  if (!UUID.test(v))
    throw new ApiError(422, "invalid", "Not a valid id", { [name]: "Not a valid id" });
  return v.toLowerCase();
}

/** An optional YYYY-MM-DD filter from the query string. */
export function dayQuery(ctx: ApiContext, name: string): string | undefined {
  const v = ctx.query.get(name);
  if (v === null || v === "") return undefined;
  const day = parseApiDay(v);
  if (!day) throw new ApiError(422, "invalid", "Not a valid date", { [name]: "Use YYYY-MM-DD" });
  return day;
}

/** { data, nextCursor, total } for one page of `rows`. */
export function listPage<R, O>(ctx: ApiContext, rows: R[], out: (r: R) => O) {
  const limit = pageLimit(ctx.query.get("limit"));
  if (limit === null)
    throw new ApiError(422, "invalid", "Not a valid limit", {
      limit: "A whole number from 1 to 100",
    });
  const offset = decodeCursor(ctx.query.get("cursor"));
  if (offset === null)
    throw new ApiError(422, "invalid", "Not a valid cursor", {
      cursor: "Use nextCursor from the last page",
    });
  const page = paginate(rows, offset, limit);
  return { data: page.data.map(out), nextCursor: page.nextCursor, total: page.total };
}
