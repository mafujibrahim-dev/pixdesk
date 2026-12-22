import type { NextRequest } from "next/server";
import { z } from "zod";
import { createRateLimiter } from "@/lib/rate-limit";
import { checkCredentials, startSignIn } from "@/server/auth";
import { clientIp, goTo, sameOrigin } from "@/server/auth-forms";

const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
});

// 5 attempts per 15 minutes per IP.
const limiter = createRateLimiter({ limit: 5, windowMs: 15 * 60 * 1000 });

/** Step 1: email and password. */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const ip = clientIp(request);
  const { allowed, retryAfterSec } = limiter.hit(`login:${ip}`);
  if (!allowed) return goTo(request, "/login", { e: "wait", s: String(retryAfterSec) });

  const form = await request.formData();
  const parsed = loginSchema.safeParse({
    email: form.get("email"),
    password: form.get("password"),
  });
  // Same answer for bad input, another email and a wrong password: the form never reveals
  // which email is allowed.
  if (!parsed.success) return goTo(request, "/login", { e: "invalid" });
  const user = await checkCredentials(parsed.data.email, parsed.data.password);
  if (!user) return goTo(request, "/login", { e: "invalid" });

  limiter.reset(`login:${ip}`);
  const stage = await startSignIn(user.id);
  return goTo(request, stage === "mfa" ? "/login/mfa" : "/setup-2fa");
}
