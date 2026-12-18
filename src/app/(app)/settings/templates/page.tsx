import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TemplateSettings } from "@/components/projects/template-settings";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { listTemplates } from "@/server/templates";

export const metadata: Metadata = { title: messages.templates.title };

export default async function TemplatesPage() {
  const owner = await requireOwner();
  const templates = await listTemplates(owner.id);
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="space-y-1">
        <Link
          href="/settings"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ChevronLeft className="size-4" aria-hidden /> {messages.settingsPage.back}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{messages.templates.title}</h1>
        <p className="text-muted-foreground text-sm">{messages.templates.settingsBody}</p>
      </div>
      <TemplateSettings templates={templates} />
    </div>
  );
}
