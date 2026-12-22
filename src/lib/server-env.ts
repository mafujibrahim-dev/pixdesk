import "server-only";
import { z } from "zod";

/** Server-only env. Importing this from a client component fails the build. */
const serverSchema = z.object({
  DATABASE_URL: z.string().min(1),
  ALLOWED_EMAIL: z.email(),
  /**
   * Folder for the backup files (absolute path), outside the website and the app folder on the
   * server. Without it: backups/app in the project, except in production (then no backups).
   */
  BACKUP_DIR: z.string().min(1).optional(),
  /**
   * Encrypts vault secrets, webhook secrets and authenticator keys, and signs the session
   * cookie (src/lib/vault-crypto.ts, src/lib/auth/session-cookie.ts). Required: no sign-in without it.
   */
  VAULT_KEY: z.string().min(1),
  VAULT_KEY_VERSION: z.coerce.number().int().min(1).default(1),
  VAULT_KEY_OLD: z.string().min(1).optional(),
  VAULT_KEY_OLD_VERSION: z.coerce.number().int().min(1).optional(),
  /** Phase 4: lets /api/cron run the background jobs (for hosts that sleep). */
  CRON_SECRET: z.string().min(24).optional(),
  /** Telegram bot (pnpm telegram:init). polling: the server asks Telegram (development);
   *  webhook: Telegram calls /api/telegram (production); off: no bot. */
  TELEGRAM_BOT_TOKEN: z.string().min(20).optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().min(16).optional(),
  TELEGRAM_MODE: z.enum(["polling", "webhook", "off"]).optional(),
  /** Tests only: a stand-in for https://api.telegram.org. */
  TELEGRAM_API_URL: z.url().optional(),
});

const raw = {
  DATABASE_URL: process.env.DATABASE_URL,
  ALLOWED_EMAIL: process.env.ALLOWED_EMAIL,
  BACKUP_DIR: process.env.BACKUP_DIR || undefined,
  VAULT_KEY: process.env.VAULT_KEY || undefined,
  VAULT_KEY_VERSION: process.env.VAULT_KEY_VERSION || undefined,
  VAULT_KEY_OLD: process.env.VAULT_KEY_OLD || undefined,
  VAULT_KEY_OLD_VERSION: process.env.VAULT_KEY_OLD_VERSION || undefined,
  CRON_SECRET: process.env.CRON_SECRET || undefined,
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN || undefined,
  TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET || undefined,
  TELEGRAM_MODE: process.env.TELEGRAM_MODE || undefined,
  TELEGRAM_API_URL: process.env.TELEGRAM_API_URL || undefined,
};

/**
 * `next build` loads every route to collect its settings, but the build (Docker on Railway)
 * has no secrets: there the values are optional. The running server checks them strictly.
 */
const building = process.env.NEXT_PHASE === "phase-production-build";

export const serverEnv: z.output<typeof serverSchema> = building
  ? (serverSchema
      .partial()
      .parse(
        Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v || undefined])),
      ) as z.output<typeof serverSchema>)
  : serverSchema.parse(raw);
