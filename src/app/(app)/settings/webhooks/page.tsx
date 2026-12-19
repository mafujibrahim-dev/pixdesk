import { eq } from "drizzle-orm";
import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { WebhookSettings } from "@/components/settings-webhooks";
import { requireOwner } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";
import { messages } from "@/lib/i18n";
import { serverEnv } from "@/lib/server-env";
import { db, schema as s } from "@/server/core";
import { vaultReady } from "@/server/vault";
import { listDeliveries, listEndpoints } from "@/server/webhooks";

export const metadata: Metadata = { title: messages.webhooks.title };

export default async function WebhooksPage() {
  const owner = await requireOwner();
  const endpoints = await listEndpoints(owner.id);
  const [deliveries, [settings]] = await Promise.all([
    Promise.all(endpoints.map((x) => listDeliveries(owner.id, x.id, 15))),
    db
      .select({ tickedAt: s.settings.tickedAt })
      .from(s.settings)
      .where(eq(s.settings.ownerId, owner.id)),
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
        <h1 className="text-2xl font-semibold tracking-tight">{messages.webhooks.title}</h1>
        <p className="text-muted-foreground text-sm">{messages.webhooks.settingsBody}</p>
      </div>
      <WebhookSettings
        endpoints={endpoints.map((x, i) => ({ ...x, deliveries: deliveries[i] ?? [] }))}
        ready={vaultReady()}
        tickedAt={settings?.tickedAt ?? null}
        cronUrl={
          serverEnv.CRON_SECRET
            ? `${publicEnv.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/api/cron`
            : null
        }
      />
    </div>
  );
}
