import type { Metadata } from "next";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { messages } from "@/lib/i18n";
import { currentSession, pendingFactor } from "@/server/auth";
import { AuthCard } from "../auth-card";
import { CodeFields } from "../code-fields";

export const metadata: Metadata = { title: "Set up two-factor authentication" };

const t = messages.auth;

/** First sign-in without an authenticator: scan, then confirm with the code it shows. */
export default async function SetupTwoFactorPage({
  searchParams,
}: {
  searchParams: Promise<{ e?: string }>;
}) {
  const cur = await currentSession();
  if (cur?.session.stage === "ok") redirect("/dashboard");
  if (!cur || cur.session.stage !== "setup-2fa") redirect("/auth/expired");
  const { e } = await searchParams;
  const pending = await pendingFactor(cur.user.id, cur.user.email);
  const svg = await QRCode.toString(pending.url, { type: "svg", margin: 1 });

  return (
    <AuthCard title={t.setupTitle} description={t.setupHelp}>
      <div className="mb-4 flex justify-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`}
          alt={t.qrAlt}
          className="size-48 rounded-md bg-white p-2"
        />
      </div>
      <p className="text-muted-foreground mb-4 text-xs break-all">
        {t.setupSecret} <code className="text-foreground">{pending.secret}</code>
      </p>
      <CodeFields
        step="setup"
        factors={[{ id: pending.id, name: pending.name }]}
        selected={pending.id}
        error={e === "code" ? t.invalidCode : undefined}
      />
      <form action="/auth/signout" method="post" className="mt-4 text-center">
        <button type="submit" className="text-muted-foreground text-sm underline">
          {messages.header.signOut}
        </button>
      </form>
    </AuthCard>
  );
}
