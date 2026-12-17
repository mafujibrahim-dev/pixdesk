import "server-only";
import { z } from "zod";

/** Server-only env. Importing this from a client component fails the build. */
const serverSchema = z.object({
  DATABASE_URL: z.string().min(1),
  ALLOWED_EMAIL: z.email(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
});

export const serverEnv = serverSchema.parse({
  DATABASE_URL: process.env.DATABASE_URL,
  ALLOWED_EMAIL: process.env.ALLOWED_EMAIL,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
});
