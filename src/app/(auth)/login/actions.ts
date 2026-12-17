"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isAllowedEmail } from "@/lib/auth/allowlist";
import { fill, messages } from "@/lib/i18n";
import { createRateLimiter } from "@/lib/rate-limit";
import { serverEnv } from "@/lib/server-env";
import { createClient } from "@/lib/supabase/server";

const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
});

// 5 attempts per 15 minutes per IP.
const limiter = createRateLimiter({ limit: 5, windowMs: 15 * 60 * 1000 });

export type LoginState = { error?: string };

export async function signIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
  const { allowed, retryAfterSec } = limiter.hit(`login:${ip}`);
  if (!allowed) return { error: fill(messages.auth.tooMany, { seconds: retryAfterSec }) };

  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  // Same generic message for bad input, wrong email and wrong password:
  // the form never reveals which email is allowed.
  if (!parsed.success) return { error: messages.auth.invalid };
  if (!isAllowedEmail(parsed.data.email, serverEnv.ALLOWED_EMAIL)) {
    return { error: messages.auth.invalid };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: messages.auth.invalid };

  limiter.reset(`login:${ip}`);
  // The middleware sends the session on to /setup-2fa or /login/mfa as needed.
  redirect("/login/mfa");
}
