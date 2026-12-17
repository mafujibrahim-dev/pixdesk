import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { InvoiceForm } from "@/components/invoices/invoice-form";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { todayKey } from "@/lib/time";
import { invoiceFormOptions } from "@/server/invoices";

const t = messages.invoices;
export const metadata: Metadata = { title: t.newTitle };

export default async function NewInvoicePage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string; project?: string }>;
}) {
  const owner = await requireOwner();
  const sp = await searchParams;
  const options = await invoiceFormOptions(owner.id);
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <Link
        href="/invoices"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden /> {t.back}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">{t.newTitle}</h1>
      <InvoiceForm
        options={options}
        defaults={{ clientId: sp.client, projectId: sp.project }}
        today={todayKey()}
      />
    </div>
  );
}
