import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { IntegrationSettings } from "@/components/settings-integrations";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { leadSourceOptions } from "@/server/clients";
import { listInboundLinks } from "@/server/inbox";

export const metadata: Metadata = { title: messages.inbox.title };

export default async function IntegrationsPage() {
  const owner = await requireOwner();
  const [links, sources] = await Promise.all([
    listInboundLinks(owner.id),
    leadSourceOptions(owner.id),
  ]);
  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div className="space-y-1">
        <Link
          href="/settings"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ChevronLeft className="size-4" aria-hidden /> {messages.settingsPage.back}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{messages.inbox.title}</h1>
        <p className="text-muted-foreground text-sm">{messages.inbox.settingsBody}</p>
      </div>
      <IntegrationSettings links={links} sources={sources} />
    </div>
  );
}
