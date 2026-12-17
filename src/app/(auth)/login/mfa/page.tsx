"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/misc";
import { fill, messages } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { AuthCard } from "../../auth-card";
import { CodeInput } from "../../code-input";

const t = messages.auth;

export default function MfaChallengePage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // With more than one authenticator (e.g. phone + the e2e test one), let the user pick.
  const [factors, setFactors] = useState<{ id: string; name: string }[]>([]);
  const [factorId, setFactorId] = useState("");

  useEffect(() => {
    createClient()
      .auth.mfa.listFactors()
      .then(({ data }) => {
        const verified = (data?.totp ?? []).filter((f) => f.status === "verified");
        setFactors(
          verified.map((f, i) => ({
            id: f.id,
            name: f.friendly_name || fill(t.unnamedFactor, { n: i + 1 }),
          })),
        );
        // Default to your own authenticator, not the one the automated tests use.
        const preferred = verified.find((f) => f.friendly_name !== "e2e") ?? verified[0];
        setFactorId((current) => current || preferred?.id || "");
      });
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const supabase = createClient();
    const { data: listed, error: listError } = await supabase.auth.mfa.listFactors();
    const verified = listed?.totp.filter((f) => f.status === "verified") ?? [];
    const factor = verified.find((f) => f.id === factorId) ?? verified[0];
    if (listError || !factor) {
      router.replace("/setup-2fa");
      return;
    }
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId: factor.id,
      code,
    });
    if (verifyError) {
      setError(t.invalidCode);
      setCode("");
      setPending(false);
      return;
    }
    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <AuthCard title={t.mfaTitle} description={t.mfaHelp}>
      <form onSubmit={onSubmit} className="space-y-4">
        {factors.length > 1 ? (
          <div className="space-y-1.5">
            <label htmlFor="factor" className="text-sm font-medium">
              {t.authenticator}
            </label>
            <Select id="factor" value={factorId} onChange={(e) => setFactorId(e.target.value)}>
              {factors.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        <CodeInput value={code} onChange={setCode} />
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={pending || code.length !== 6}>
          {pending ? t.verifying : t.verify}
        </Button>
      </form>
      <form action="/auth/signout" method="post" className="mt-4 text-center">
        <button type="submit" className="text-muted-foreground text-sm underline">
          {messages.header.signOut}
        </button>
      </form>
    </AuthCard>
  );
}
