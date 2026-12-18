import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DataSettings } from "@/components/settings-data";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { backupsAvailable, listBackups } from "@/server/backup";

export const metadata: Metadata = { title: messages.data.title };

export default async function DataPage() {
  const owner = await requireOwner();
  const backups = await listBackups(owner.id);
  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <div className="space-y-1">
        <Link
          href="/settings"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ChevronLeft className="size-4" aria-hidden /> {messages.settingsPage.back}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{messages.data.title}</h1>
        <p className="text-muted-foreground text-sm">{messages.data.settingsBody}</p>
      </div>
      <DataSettings backups={backups} available={backupsAvailable()} />
    </div>
  );
}
