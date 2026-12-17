import type { Metadata } from "next";
import { RetainersView } from "@/components/invoices/retainers-view";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { todayKey } from "@/lib/time";
import { invoiceFormOptions } from "@/server/invoices";
import { listRetainers, retainerToInput } from "@/server/retainers";

export const metadata: Metadata = { title: messages.retainers.title };

export default async function RetainersPage() {
  const owner = await requireOwner();
  const [retainers, options] = await Promise.all([
    listRetainers(owner.id),
    invoiceFormOptions(owner.id),
  ]);
  return (
    <div className="mx-auto w-full max-w-4xl">
      <RetainersView
        retainers={retainers}
        initial={Object.fromEntries(retainers.map((r) => [r.id, retainerToInput(r)]))}
        options={options}
        today={todayKey()}
      />
    </div>
  );
}
