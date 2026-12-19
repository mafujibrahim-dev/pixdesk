import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TelegramSettings } from "@/components/settings-telegram";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { telegramStatus } from "@/server/telegram";

export const metadata: Metadata = { title: messages.telegram.title };

export default async function TelegramPage() {
  const owner = await requireOwner();
  const status = await telegramStatus(owner.id);
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <div className="space-y-1">
        <Link
          href="/settings"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ChevronLeft className="size-4" aria-hidden /> {messages.settingsPage.back}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{messages.telegram.title}</h1>
        <p className="text-muted-foreground text-sm">{messages.telegram.settingsBody}</p>
      </div>
      <TelegramSettings status={status} />
    </div>
  );
}
