import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { sealBackup } from "@/lib/backup-crypto";
import { fill, messages } from "@/lib/i18n";
import { serverEnv } from "@/lib/server-env";
import { localDateKey } from "@/lib/time";
import { addDaysKey } from "@/lib/timekeeping";
import { newestBackupFile } from "./backup";
import { db, matched, schema as s, UserError } from "./core";
import { vaultKeys } from "./keys";
import { sendFile, telegramReady } from "./telegram";

/*
 * The weekly off-site copy: the newest backup, encrypted with VAULT_KEY, sent to your Telegram
 * chat. The server's folder protects against mistakes in the app; this protects against losing
 * the hosting account. `pnpm db:restore` reads the file.
 */

const t = messages.telegram;
const WEEK = 7;
/** After a failed send, wait this long before trying again (the scheduler runs every minute). */
const RETRY_MS = 3_600_000;
const lastFailure = new Map<string, number>();

export type OffsiteResult = "sent" | "not-due" | "not-linked" | "no-backup";

/** Sends the copy when a week has passed since the last one (or now, with `force`). */
export async function weeklyOffsite(
  ownerId: string,
  today: string,
  force = false,
): Promise<OffsiteResult> {
  if (!telegramReady() || !serverEnv.TELEGRAM_BOT_TOKEN || !serverEnv.VAULT_KEY)
    return "not-linked";
  const [row] = await db
    .select({ chatId: s.settings.telegramChatId, sentOn: s.settings.offsiteSentOn })
    .from(s.settings)
    .where(eq(s.settings.ownerId, ownerId));
  if (!row?.chatId) return "not-linked";
  const due = force || !row.sentOn || row.sentOn <= addDaysKey(today, -WEEK);
  if (!due || (!force && Date.now() - (lastFailure.get(ownerId) ?? 0) < RETRY_MS)) return "not-due";

  // Claim the week first (compare-and-set), so two servers never both send it.
  const claim = await db
    .update(s.settings)
    .set({ offsiteSentOn: today })
    .where(
      and(
        eq(s.settings.ownerId, ownerId),
        row.sentOn ? eq(s.settings.offsiteSentOn, row.sentOn) : isNull(s.settings.offsiteSentOn),
      ),
    );
  if (matched(claim) !== 1) return "not-due";
  const undo = () =>
    db
      .update(s.settings)
      .set({ offsiteSentOn: row.sentOn })
      .where(and(eq(s.settings.ownerId, ownerId), eq(s.settings.offsiteSentOn, today)));

  try {
    const file = await newestBackupFile(ownerId);
    if (!file) {
      await undo();
      return "no-backup";
    }
    const taken = localDateKey(file.createdAt);
    await sendFile(
      row.chatId,
      `pixdesk-backup-${taken}.json.gz.enc`,
      sealBackup(file.bytes, vaultKeys()[0]!),
      fill(t.offsiteCaption, { date: taken }),
    );
    lastFailure.delete(ownerId);
    return "sent";
  } catch (err) {
    await undo();
    lastFailure.set(ownerId, Date.now());
    throw err;
  }
}

/** Settings → Telegram: send one now. */
export async function offsiteNow(ownerId: string, today: string) {
  const r = await weeklyOffsite(ownerId, today, true);
  if (r === "not-linked") throw new UserError(t.notLinked);
  if (r === "no-backup") throw new UserError(t.offsiteNoBackup);
}
