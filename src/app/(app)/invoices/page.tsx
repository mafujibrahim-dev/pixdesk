import type { Metadata } from "next";
import { Suspense } from "react";
import { InvoicesView } from "@/components/invoices/invoices-view";
import { INVOICE_FILTERS, type InvoiceFilter } from "@/lib/invoice";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { todayKey } from "@/lib/time";
import { clientOptions } from "@/server/clients";
import { listInvoices } from "@/server/invoices";

export const metadata: Metadata = { title: messages.invoices.title };

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; client?: string }>;
}) {
  const owner = await requireOwner();
  const sp = await searchParams;
  const filter = (INVOICE_FILTERS as readonly string[]).includes(sp.status ?? "")
    ? (sp.status as InvoiceFilter)
    : "all";
  const clientId = sp.client && /^[0-9a-f-]{36}$/i.test(sp.client) ? sp.client : "";
  const [invoices, clients] = await Promise.all([
    listInvoices(owner.id, { clientId: clientId || undefined }),
    clientOptions(owner.id),
  ]);
  return (
    <div className="mx-auto w-full max-w-6xl">
      <Suspense>
        <InvoicesView
          invoices={invoices}
          clients={clients}
          filter={filter}
          clientId={clientId}
          today={todayKey()}
        />
      </Suspense>
    </div>
  );
}
