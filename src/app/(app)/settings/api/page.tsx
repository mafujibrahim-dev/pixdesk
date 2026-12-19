import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ApiSettings } from "@/components/settings-api";
import { requireOwner } from "@/lib/auth/session";
import { publicEnv as env } from "@/lib/env";
import { messages } from "@/lib/i18n";
import { listApiKeys } from "@/server/api-keys";

export const metadata: Metadata = { title: messages.api.title };

export default async function ApiPage() {
  const owner = await requireOwner();
  const keys = await listApiKeys(owner.id);
  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div className="space-y-1">
        <Link
          href="/settings"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ChevronLeft className="size-4" aria-hidden /> {messages.settingsPage.back}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{messages.api.title}</h1>
        <p className="text-muted-foreground text-sm">{messages.api.settingsBody}</p>
      </div>
      <ApiSettings keys={keys} baseUrl={`${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/api/v1`} />
    </div>
  );
}
