import type { Metadata } from "next";
import { Suspense } from "react";
import { PaymentsView } from "@/components/payments/payments-view";
import { requireOwner } from "@/lib/auth/session";
import { isMonth, monthRange, recentMonths } from "@/lib/date-range";
import { messages } from "@/lib/i18n";
import { todayKey } from "@/lib/time";
import { listPayments, paymentFormOptions, paymentTotals } from "@/server/payments";

export const metadata: Metadata = { title: messages.payments.title };

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; client?: string }>;
}) {
  const owner = await requireOwner();
  const sp = await searchParams;
  const month = isMonth(sp.month) ? sp.month : "";
  const client = sp.client && /^[0-9a-f-]{36}$/.test(sp.client) ? sp.client : "";
  const today = todayKey();
  const [payments, options] = await Promise.all([
    listPayments(owner.id, { ...(month ? monthRange(month) : {}), clientId: client || undefined }),
    paymentFormOptions(owner.id),
  ]);
  return (
    <div className="mx-auto w-full max-w-6xl">
      <Suspense>
        <PaymentsView
          payments={payments}
          totals={paymentTotals(payments)}
          options={options}
          months={recentMonths(today, 24)}
          filters={{ month, client }}
          today={today}
        />
      </Suspense>
    </div>
  );
}
