import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BusinessForm } from "@/components/money/business-form";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { todayKey } from "@/lib/time";
import { getBusiness, listPaymentProfiles } from "@/server/money-settings";

const t = messages.settingsPage;

export const metadata: Metadata = { title: t.businessTitle };

export default async function BusinessSettingsPage() {
  const owner = await requireOwner();
  const [business, profiles] = await Promise.all([
    getBusiness(owner.id),
    listPaymentProfiles(owner.id),
  ]);
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="space-y-1">
        <Link
          href="/settings"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ChevronLeft className="size-4" aria-hidden /> {t.back}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{t.businessTitle}</h1>
        <p className="text-muted-foreground text-sm">{messages.money.business.intro}</p>
      </div>
      <BusinessForm initial={business} profiles={profiles} year={todayKey().slice(0, 4)} />
    </div>
  );
}
