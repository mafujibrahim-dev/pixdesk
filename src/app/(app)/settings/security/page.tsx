import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SecuritySettings } from "@/components/settings-security";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { securityOverview } from "@/server/security";

export const metadata: Metadata = { title: messages.security.title };

export default async function SecurityPage() {
  const owner = await requireOwner();
  const overview = await securityOverview(owner.id, owner.sessionId);
  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div className="space-y-1">
        <Link
          href="/settings"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ChevronLeft className="size-4" aria-hidden /> {messages.settingsPage.back}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{messages.security.title}</h1>
        <p className="text-muted-foreground text-sm">{messages.security.settingsBody}</p>
      </div>
      <SecuritySettings {...overview} />
    </div>
  );
}
