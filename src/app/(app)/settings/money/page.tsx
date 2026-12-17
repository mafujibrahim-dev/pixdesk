import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FeeSettings, PaymentProfileSettings } from "@/components/money/fee-settings";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { listFeeProfiles, listPaymentProfiles } from "@/server/money-settings";

const t = messages.settingsPage;

export const metadata: Metadata = { title: t.moneyTitle };

export default async function MoneySettingsPage() {
  const owner = await requireOwner();
  const [fees, profiles] = await Promise.all([
    listFeeProfiles(owner.id),
    listPaymentProfiles(owner.id),
  ]);
  return (
    <div className="mx-auto w-full max-w-6xl space-y-8">
      <div className="space-y-1">
        <Link
          href="/settings"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ChevronLeft className="size-4" aria-hidden /> {t.back}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{t.moneyTitle}</h1>
      </div>
      <FeeSettings fees={fees} />
      <PaymentProfileSettings profiles={profiles} />
    </div>
  );
}
