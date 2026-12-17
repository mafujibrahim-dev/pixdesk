"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { messages } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import { AuthCard } from "../auth-card";
import { CodeInput } from "../code-input";

const t = messages.auth;

type Enrolment = { factorId: string; qrCode: string; secret: string };

export default function SetupTwoFactorPage() {
  const router = useRouter();
  const [enrolment, setEnrolment] = useState<Enrolment | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    // Strict Mode runs effects twice in dev; enrol only once.
    if (started.current) return;
    started.current = true;

    (async () => {
      const supabase = createClient();
      // Remove unfinished factors from earlier attempts so enrol doesn't fail on a name clash.
      const { data: existing } = await supabase.auth.mfa.listFactors();
      for (const f of existing?.all ?? []) {
        if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error: enrolError } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: `PixDesk ${new Date().toISOString().slice(0, 10)}`,
      });
      if (enrolError || !data) {
        setError(enrolError?.message ?? "Could not start 2FA setup.");
        return;
      }
      setEnrolment({ factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret });
    })();
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!enrolment) return;
    setPending(true);
    setError(null);
    const supabase = createClient();
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId: enrolment.factorId,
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
    <AuthCard title={t.setupTitle} description={t.setupHelp}>
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="flex justify-center">
          {enrolment ? (
            // Supabase returns the QR code as an SVG data URI.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={enrolment.qrCode}
              alt="2FA QR code"
              className="size-48 rounded-md bg-white p-2"
            />
          ) : (
            <div className="bg-muted size-48 animate-pulse rounded-md" />
          )}
        </div>
        {enrolment ? (
          <p className="text-muted-foreground text-xs break-all">
            {t.setupSecret} <code className="text-foreground">{enrolment.secret}</code>
          </p>
        ) : null}
        <CodeInput value={code} onChange={setCode} />
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <Button
          type="submit"
          className="w-full"
          disabled={!enrolment || pending || code.length !== 6}
        >
          {pending ? t.verifying : t.verify}
        </Button>
      </form>
    </AuthCard>
  );
}
