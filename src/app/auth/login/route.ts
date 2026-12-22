import type { NextRequest } from "next/server";
import { z } from "zod";
import { checkCredentials, knownDevice, startSignIn } from "@/server/auth";
import { clientIp, goTo, sameOrigin } from "@/server/auth-forms";
import { clearLimits, hitLimits, type Limit } from "@/server/limits";

const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
});

const windowMs = 15 * 60 * 1000;

/**
 * 5 attempts per 15 minutes: per browser that has signed in before, otherwise per address. A
 * visitor can fake the address, so unknown browsers also share one limit of 30.
 */
async function limitsFor(request: NextRequest): Promise<Limit[]> {
  const device = await knownDevice();
  if (device) return [{ kind: "login:device", who: device, max: 5, windowMs }];
  return [
    { kind: "login:unknown", max: 30, windowMs },
    { kind: "login:from", who: clientIp(request), max: 5, windowMs },
  ];
}

/** Step 1: email and password. */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const limits = await limitsFor(request);
  const { allowed, waitSec } = await hitLimits(limits);
  if (!allowed) return goTo(request, "/login", { e: "wait", s: String(waitSec) });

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

  await clearLimits(limits);
  const stage = await startSignIn(user.id);
  return goTo(request, stage === "mfa" ? "/login/mfa" : "/setup-2fa");
}
