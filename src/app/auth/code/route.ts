import type { NextRequest } from "next/server";
import { z } from "zod";
import { finishSetup, finishSignIn } from "@/server/auth";
import { goTo, sameOrigin } from "@/server/auth-forms";

const codeSchema = z.object({
  step: z.enum(["mfa", "setup"]),
  factorId: z.uuid(),
  code: z.string().regex(/^\d{6}$/),
});

/** Step 2: the 6-digit code (sign-in), or the first code from a new authenticator (setup). */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const form = await request.formData();
  const step = form.get("step") === "setup" ? "setup" : "mfa";
  const back = step === "setup" ? "/setup-2fa" : "/login/mfa";
  const parsed = codeSchema.safeParse({
    step,
    factorId: form.get("factorId"),
    code: String(form.get("code") ?? "").replace(/\s/g, ""),
  });
  if (!parsed.success) return goTo(request, back, { e: "code" });

  const { factorId, code } = parsed.data;
  const result =
    step === "setup" ? await finishSetup(factorId, code) : await finishSignIn(factorId, code);
  if (result === "ok") return goTo(request, "/dashboard");
  if (result === "locked") return goTo(request, "/login", { e: "locked" });
  if (result === "gone") return goTo(request, "/auth/expired");
  if (typeof result === "object") {
    return goTo(request, back, { e: "wait", s: String(result.waitSec), f: factorId });
  }
  // Back to the code page, on the authenticator just tried.
  return goTo(request, back, { e: "code", f: factorId });
}
