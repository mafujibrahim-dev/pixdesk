import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InvoiceView } from "@/components/invoices/invoice-view";
import { requireOwner } from "@/lib/auth/session";
import { messages } from "@/lib/i18n";
import { todayKey } from "@/lib/time";
import { getInvoice } from "@/server/invoices";

type Props = { params: Promise<{ id: string }> };
const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const owner = await requireOwner();
  const inv = isUuid(id) ? await getInvoice(owner.id, id) : null;
  return { title: inv?.number ?? messages.invoices.title };
}

export default async function InvoicePage({ params }: Props) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const owner = await requireOwner();
  const inv = await getInvoice(owner.id, id);
  if (!inv) notFound();
  return (
    <div className="mx-auto w-full max-w-4xl">
      <InvoiceView inv={inv} today={todayKey()} />
    </div>
  );
}
