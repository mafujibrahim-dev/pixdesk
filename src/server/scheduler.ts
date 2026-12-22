import "server-only";
import { timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { serverEnv } from "@/lib/server-env";
import { todayKey } from "@/lib/time";
import { takeBackup } from "./backup";
import { db, schema as s } from "./core";
import { syncNotifications } from "./notifications";
import { pruneLimits } from "./limits";
import { weeklyOffsite } from "./offsite";
import { maybeSendDigest, pruneTelegram, sendAlerts } from "./telegram";
import { dispatchWebhooks, pruneWebhooks, queueOverdueTasks } from "./webhooks";

/**
 * Background jobs, once a minute: reminders, retainers, repeating expenses and the daily backup
 * (the same sync a page load runs, with its 5-minute throttle), task.overdue events, Telegram
 * alerts and the daily digest, and webhook delivery. Every job claims its work in the database first, so two servers (your PC and
 * the live one) or a tick plus a page load never do anything twice.
 */
const TICK_MS = 60_000;
let lastPrune = 0;

export async function runTick(now = new Date()) {
  const owners = await db.select({ ownerId: s.settings.ownerId }).from(s.settings);
  for (const { ownerId } of owners) {
    await syncNotifications(ownerId, now).catch((err) => console.error("[tick] sync", err));
    await queueOverdueTasks(ownerId, now).catch((err) => console.error("[tick] overdue", err));
    await sendAlerts(ownerId, now).catch((err) => console.error("[tick] telegram alerts", err));
    await maybeSendDigest(ownerId, now).catch((err) => console.error("[tick] digest", err));
    await weeklyOffsite(ownerId, todayKey(now)).catch((err) =>
      console.error("[tick] off-site backup copy", (err as Error).message),
    );
    await db.update(s.settings).set({ tickedAt: now }).where(eq(s.settings.ownerId, ownerId));
  }
  await dispatchWebhooks();
  if (now.getTime() - lastPrune > 3_600_000) {
    lastPrune = now.getTime();
    await pruneWebhooks();
    await pruneLimits().catch((err) => console.error("[tick] prune limits", err));
    await pruneTelegram().catch((err) => console.error("[tick] prune telegram", err));
  }
}

type Globals = typeof globalThis & { __pixdeskTicker?: ReturnType<typeof setInterval> };

/** Starts the once-a-minute ticker (from instrumentation.ts). Set SCHEDULER=off to skip it. */
export function startScheduler() {
  const g = globalThis as Globals;
  if (g.__pixdeskTicker || process.env.SCHEDULER === "off") return;
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await runTick();
    } catch (err) {
      console.error("[tick]", err);
    } finally {
      busy = false;
    }
  };
  g.__pixdeskTicker = setInterval(tick, TICK_MS);
  g.__pixdeskTicker.unref?.();
  setTimeout(tick, 15_000).unref?.();
}

/**
 * POST /api/cron with "Authorization: Bearer <CRON_SECRET>": runs one tick. For hosts that put
 * an idle app to sleep (a cPanel cron job or n8n can call it every few minutes).
 */
export async function handleCron(req: Request): Promise<Response> {
  const secret = serverEnv.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not set" }, { status: 404 });
  const given = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const started = Date.now();
  // Before a release changes the database, deploy.sh asks the running version for a backup.
  if (new URL(req.url).searchParams.get("do") === "backup") {
    const owners = await db.select({ ownerId: s.settings.ownerId }).from(s.settings);
    for (const { ownerId } of owners) await takeBackup(ownerId, "manual");
    return Response.json({ ok: true, backups: owners.length });
  }
  await runTick();
  return Response.json({ ok: true, ms: Date.now() - started });
}
