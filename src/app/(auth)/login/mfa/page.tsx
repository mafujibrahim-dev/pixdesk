import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { fill, messages } from "@/lib/i18n";
import { currentSession, verifiedFactors } from "@/server/auth";
import { AuthCard } from "../../auth-card";
import { CodeFields } from "../../code-fields";

export const metadata: Metadata = { title: "Two-factor code" };

const t = messages.auth;

export default async function MfaChallengePage({
  searchParams,
}: {
  searchParams: Promise<{ e?: string; f?: string; s?: string }>;
}) {
  const cur = await currentSession();
  if (cur?.session.stage === "ok") redirect("/dashboard");
  if (!cur || cur.session.stage !== "mfa") redirect("/auth/expired");
  const { e, f, s } = await searchParams;
  const factors = (await verifiedFactors(cur.user.id)).map(({ id, name }) => ({ id, name }));
  // Default to your own authenticator, not the one the automated tests use.
  const preferred = factors.find((x) => x.name !== "e2e") ?? factors[0];
  const selected = factors.some((x) => x.id === f) ? f! : (preferred?.id ?? "");

  return (
    <AuthCard title={t.mfaTitle} description={t.mfaHelp}>
      <CodeFields
        step="mfa"
        factors={factors}
        selected={selected}
        error={
          e === "code"
            ? t.invalidCode
            : e === "wait"
              ? fill(t.tooManyCodes, { minutes: Math.max(1, Math.ceil((Number(s) || 60) / 60)) })
              : undefined
        }
      />
      <form action="/auth/signout" method="post" className="mt-4 text-center">
        <button type="submit" className="text-muted-foreground text-sm underline">
          {messages.header.signOut}
        </button>
      </form>
    </AuthCard>
  );
}
