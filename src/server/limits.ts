import "server-only";
import { createHash } from "node:crypto";
import { eq, inArray, lt, sql } from "drizzle-orm";
import { db, schema as s, sqlTime } from "./core";

/*
 * Attempt limits for signing in and unlocking the vault, counted in the database: the server may
 * restart the app or run several copies of it, and a count in memory would start over each time.
 */

const r = s.rateLimits;

export type Limit = {
  /** What is counted, e.g. "login:from". */
  kind: string;
  /** Who, when it isn't everyone: an address, a device, an account. Stored only as a hash. */
  who?: string;
  max: number;
  windowMs: number;
};

const keyOf = (l: Pick<Limit, "kind" | "who">) =>
  l.who === undefined
    ? l.kind
    : `${l.kind}:${createHash("sha256").update(l.who).digest("hex").slice(0, 40)}`;

/**
 * Records an attempt against each limit, in order, and stops at the first one that is used up:
 * later limits then get no new rows, so faked addresses can't fill the table. The count is one
 * atomic statement: attempts sent at the same moment are all counted.
 */
export async function hitLimits(limits: Limit[]): Promise<{ allowed: boolean; waitSec: number }> {
  for (const l of limits) {
    const key = keyOf(l);
    const now = new Date();
    const over = sql`${r.resetAt} <= ${sqlTime(now)}`;
    const resetAt = new Date(now.getTime() + l.windowMs);
    const [result] = await db
      .insert(r)
      .values({ key, count: 1, resetAt })
      // MySQL applies these left to right (Drizzle keeps the table's column order), so `count`
      // still sees the old reset_at. e2e/limits.spec.ts would notice if that changed.
      .onDuplicateKeyUpdate({
        set: {
          count: sql`last_insert_id(if(${over}, 1, ${r.count} + 1))`,
          resetAt: sql`if(${over}, ${sqlTime(resetAt)}, ${r.resetAt})`,
        },
      });
    // This attempt's own number, even among many at once: last_insert_id() hands it back (0 for
    // a new row, which is the first attempt).
    if (Number(result.insertId) > l.max) {
      const [row] = await db.select().from(r).where(eq(r.key, key));
      const left = (row?.resetAt.getTime() ?? now.getTime()) - now.getTime();
      return { allowed: false, waitSec: Math.max(1, Math.ceil(left / 1000)) };
    }
  }
  return { allowed: true, waitSec: 0 };
}

/** After a success: those attempts no longer count. */
export async function clearLimits(limits: Pick<Limit, "kind" | "who">[]) {
  await db.delete(r).where(inArray(r.key, limits.map(keyOf)));
}

/** Counts whose window is over (the scheduler, hourly). */
export async function pruneLimits(now = new Date()) {
  await db.delete(r).where(lt(r.resetAt, now));
}
