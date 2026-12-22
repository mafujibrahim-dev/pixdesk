import {
  Building2,
  DatabaseBackup,
  KeyRound,
  Send,
  Inbox,
  Webhook,
  LayoutTemplate,
  Percent,
  ShieldCheck,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { InstallApp } from "@/components/pwa";
import { messages } from "@/lib/i18n";

const t = messages.settingsPage;

export const metadata: Metadata = { title: t.title };

const SECTIONS: { href: string; icon: LucideIcon; title: string; body: string }[] = [
  { href: "/settings/business", icon: Building2, title: t.businessTitle, body: t.businessBody },
  { href: "/settings/money", icon: Percent, title: t.moneyTitle, body: t.moneyBody },
  {
    href: "/settings/security",
    icon: ShieldCheck,
    title: messages.security.title,
    body: messages.security.settingsBody,
  },
  {
    href: "/settings/templates",
    icon: LayoutTemplate,
    title: messages.templates.title,
    body: messages.templates.settingsBody,
  },
  {
    href: "/settings/data",
    icon: DatabaseBackup,
    title: messages.data.title,
    body: messages.data.settingsBody,
  },
  {
    href: "/settings/api",
    icon: KeyRound,
    title: messages.api.title,
    body: messages.api.settingsBody,
  },
  {
    href: "/settings/integrations",
    icon: Inbox,
    title: messages.inbox.title,
    body: messages.inbox.settingsBody,
  },
  {
    href: "/settings/telegram",
    icon: Send,
    title: messages.telegram.title,
    body: messages.telegram.settingsBody,
  },
  {
    href: "/settings/webhooks",
    icon: Webhook,
    title: messages.webhooks.title,
    body: messages.webhooks.settingsBody,
  },
  { href: "/settings/trash", icon: Trash2, title: messages.trash.title, body: t.trashBody },
];

export default function SettingsPage() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
      <div className="grid gap-3 md:grid-cols-2">
        {SECTIONS.map(({ href, icon: Icon, title, body }) => (
          <Link
            key={href}
            href={href}
            className="hover:bg-accent flex items-start gap-3 rounded-xl border p-4 transition-colors"
          >
            <Icon className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
            <div>
              <p className="font-medium">{title}</p>
              <p className="text-muted-foreground text-sm">{body}</p>
            </div>
          </Link>
        ))}
      </div>
      <InstallApp />
    </div>
  );
}
