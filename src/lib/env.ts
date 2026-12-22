import { z } from "zod";

/**
 * Public env: safe in the browser bundle. Next.js inlines NEXT_PUBLIC_* at build time,
 * so each one has to be referenced by its full name here.
 */
const publicSchema = z.object({
  /** Only for the backup files in Supabase Storage, until step M3 moves them to the server. */
  NEXT_PUBLIC_SUPABASE_URL: z.url().optional(),
  NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
});

export const publicEnv = publicSchema.parse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || undefined,
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
});
