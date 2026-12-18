import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { InvoiceForm } from "@/components/invoices/invoice-form";
import { requireOwner } from "@/lib/auth/session";
import { fill, messages } from "@/lib/i18n";
import { todayKey } from "@/lib/time";
import { getInvoice, invoiceFormOptions, invoiceToInput } from "@/server/invoices";

const t = messages.invoices;
type Props = { params: Promise<{ id: string }> };
const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

export const metadata: Metadata = { title: t.title };

export default async function EditInvoicePage({ params }: Props) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const owner = await requireOwner();
  const [inv, options] = await Promise.all([
    getInvoice(owner.id, id),
    invoiceFormOptions(owner.id),
  ]);
  if (!inv) notFound();
  // Sent invoices are locked: the invoice page explains void + copy.
  if (inv.status !== "draft") redirect(`/invoices/${id}`);
  const input = invoiceToInput(inv);
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <Link
        href={`/invoices/${id}`}
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden /> {inv.number}
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">
        {fill(t.editTitle, { number: inv.number })}
      </h1>
      <InvoiceForm
        options={options}
        today={todayKey()}
        initial={{
          id: inv.id,
          number: inv.number,
          clientId: input.clientId,
          currency: input.currency,
          issueDate: input.issueDate,
          dueDate: input.dueDate,
          taxPercent: input.taxPercent ?? "",
          taxLabel: input.taxLabel ?? "",
          paymentProfileId: input.paymentProfileId ?? "",
          notes: input.notes ?? "",
          rateToBdt: input.rateToBdt ?? "",
          rateToReporting: input.rateToReporting ?? "",
          rateManual: input.rateManual ?? false,
          lines: input.items.map((x) => ({
            id: x.id ?? "",
            projectId: x.projectId ?? "",
            description: x.description,
            qty: x.qty,
            unit: x.unit,
          })),
        }}
      />
    </div>
  );
}
