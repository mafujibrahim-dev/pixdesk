/**
 * pnpm telegram:init (or double-click scripts\telegram-init.cmd)
 * Asks for the bot token from @BotFather (shown as *), checks it with Telegram, and saves
 * TELEGRAM_BOT_TOKEN, a random TELEGRAM_WEBHOOK_SECRET and TELEGRAM_MODE=polling to .env.local.
 * The token is never printed. On the live server, set the same token with TELEGRAM_MODE=webhook.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { upsertEnv } from "./env-file";
import { askHidden } from "./prompt";

const ENV_PATH = resolve(process.cwd(), ".env.local");

async function main() {
  const token = (await askHidden("Bot token from @BotFather: ")).trim();
  if (!/^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(token)) {
    throw new Error("That doesn't look like a bot token (it looks like 123456789:AAE…).");
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/getMe`).catch(() => null);
  const body = (await res?.json().catch(() => null)) as {
    ok?: boolean;
    result?: { username?: string };
  } | null;
  if (!body?.ok)
    throw new Error("Telegram didn't accept that token. Copy it again from @BotFather.");

  const text = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, "utf8") : "";
  const updates: Record<string, string> = { TELEGRAM_BOT_TOKEN: token, TELEGRAM_MODE: "polling" };
  if (!/^TELEGRAM_WEBHOOK_SECRET=.+/m.test(text)) {
    updates.TELEGRAM_WEBHOOK_SECRET = randomBytes(24).toString("base64url");
  }
  writeFileSync(ENV_PATH, upsertEnv(text, updates), "utf8");
  console.log(`✓ Saved. Your bot is @${body.result?.username ?? "?"}.`);
  console.log(
    '  Restart PixDesk (pnpm dev), then open Settings → Telegram and click "Link my chat".',
  );
}

main().catch((err: unknown) => {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
