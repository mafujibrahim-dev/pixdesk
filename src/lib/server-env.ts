import "server-only";
import { z } from "zod";

/** Server-only env. Importing this from a client component fails the build. */
const serverSchema = z.object({
  DATABASE_URL: z.string().min(1),
  ALLOWED_EMAIL: z.email(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  /** Access vault key (src/lib/vault-crypto.ts). Optional: without it the vault is locked. */
  VAULT_KEY: z.string().min(1).optional(),
  VAULT_KEY_VERSION: z.coerce.number().int().min(1).default(1),
  VAULT_KEY_OLD: z.string().min(1).optional(),
  VAULT_KEY_OLD_VERSION: z.coerce.number().int().min(1).optional(),
  /** Phase 4: lets /api/cron run the background jobs (for hosts that sleep). */
  CRON_SECRET: z.string().min(24).optional(),
});

export const serverEnv = serverSchema.parse({
  DATABASE_URL: process.env.DATABASE_URL,
  ALLOWED_EMAIL: process.env.ALLOWED_EMAIL,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  VAULT_KEY: process.env.VAULT_KEY || undefined,
  VAULT_KEY_VERSION: process.env.VAULT_KEY_VERSION || undefined,
  VAULT_KEY_OLD: process.env.VAULT_KEY_OLD || undefined,
  VAULT_KEY_OLD_VERSION: process.env.VAULT_KEY_OLD_VERSION || undefined,
  CRON_SECRET: process.env.CRON_SECRET || undefined,
});
