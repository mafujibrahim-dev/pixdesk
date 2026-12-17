"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { AuthCard } from "../../auth-card";
import { CodeInput } from "../../code-input";

const t = messages.auth;

export default function MfaChallengePage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const supabase = createClient();
    const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
    const factor = factors?.totp.find((f) => f.status === "verified");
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
