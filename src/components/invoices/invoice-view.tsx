"use client";

import {
  ArrowLeft,
  Ban,
  Copy,
  Download,
  MoreHorizontal,
  Pencil,
  Send,
  Trash2,
  Undo2,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { useDelete } from "@/components/use-delete";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatDate } from "@/lib/format";
import { formatPercentBp } from "@/lib/fx";
import { fill, messages } from "@/lib/i18n";
import { displayStatus, formatQty } from "@/lib/invoice";
import { formatMoney } from "@/lib/money";
import { copyInvoiceAction, setInvoiceStatusAction } from "@/server/actions/money";
import type { InvoiceDetail } from "@/server/invoices";
import { InvoiceStatusBadge } from "./status-badge";

const t = messages.invoices;
const a = t.actions;

export function InvoiceView({ inv, today }: { inv: InvoiceDetail; today: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const remove = useDelete();
  const [pending, start] = useTransition();
  const c = inv.currency;
  const total = BigInt(inv.total);
  const paid = BigInt(inv.paid);
  const balance = total - paid;
  const open = inv.status === "sent" || inv.status === "partially_paid";
  const b = inv.business;

  const setStatus = (to: "sent" | "draft" | "void", done: string) =>
    start(async () => {
      const res = await setInvoiceStatusAction({ id: inv.id, to });
      if (res.ok) toast.success(done);
      else toast.error(res.error);
    });

  const voidIt = async () => {
    const ok = await confirm({
      title: fill(a.voidConfirm, { number: inv.number }),
      body: a.voidBody,
      confirmLabel: a.void,
      destructive: true,
    });
    if (ok) setStatus("void", a.voidDone);
  };

  const copy = () =>
    start(async () => {
      const res = await copyInvoiceAction({ id: inv.id });
      if (!res.ok) return void toast.error(res.error);
      toast.success(messages.invoices.updated);
      router.push(`/invoices/${res.data}/edit`);
    });

  return (
    <div className="space-y-6">
      <Link
        href="/invoices"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden /> {t.back}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{inv.number}</h1>
            <InvoiceStatusBadge status={displayStatus(inv.status, inv.dueDate, today)} />
          </div>
          <p className="text-muted-foreground mt-1 text-sm">
            <Link href={`/clients/${inv.client.id}`} className="hover:underline">
              {inv.client.name}
            </Link>
            {inv.sentAt ? ` · ${fill(t.sentOn, { date: formatDate(inv.sentAt) })}` : null}
            {inv.retainerId ? ` · ${t.fromRetainer}` : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <a href={`/invoices/${inv.id}/pdf`} download>
              <Download aria-hidden /> {a.pdf}
            </a>
          </Button>
          {inv.status === "draft" ? (
            <>
              <Button asChild variant="outline">
                <Link href={`/invoices/${inv.id}/edit`}>
                  <Pencil aria-hidden /> {a.edit}
                </Link>
              </Button>
              <Button disabled={pending} onClick={() => setStatus("sent", a.markSentDone)}>
                <Send aria-hidden /> {a.markSent}
              </Button>
            </>
          ) : null}
          {open ? (
            <Button asChild>
              <Link href={`/payments?new=1&invoice=${inv.id}`}>
                <Wallet aria-hidden /> {a.logPayment}
              </Link>
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`${messages.common.more}: ${inv.number}`}
              >
                <MoreHorizontal aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={copy}>
                <Copy /> {a.copy}
              </DropdownMenuItem>
              {inv.status === "sent" && paid === 0n ? (
                <DropdownMenuItem onSelect={() => setStatus("draft", a.unsendDone)}>
                  <Undo2 /> {a.unsend}
                </DropdownMenuItem>
              ) : null}
              {inv.status !== "void" ? (
                <DropdownMenuItem onSelect={voidIt}>
                  <Ban /> {a.void}
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                destructive
                onSelect={() =>
                  remove(
                    { type: "invoice", id: inv.id, label: inv.number },
                    { onDeleted: () => router.push("/invoices") },
                  )
                }
              >
                <Trash2 /> {messages.common.delete}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Preview: the same content as the PDF. */}
      <article className="bg-card rounded-xl border p-6 shadow-sm sm:p-10">
        <div className="flex flex-wrap justify-between gap-6">
          <div className="text-sm">
            <p className="font-semibold">{b.businessName}</p>
            {b.businessAddress ? (
              <p className="text-muted-foreground whitespace-pre-line">{b.businessAddress}</p>
            ) : null}
            {b.businessEmail ? <p className="text-muted-foreground">{b.businessEmail}</p> : null}
            {b.taxId ? (
              <p className="text-muted-foreground">{fill(t.taxId, { id: b.taxId })}</p>
            ) : null}
          </div>
          <div className="text-right text-sm">
            <p className="text-2xl font-semibold">{t.invoice}</p>
            <p className="font-medium">{inv.number}</p>
            <p className="text-muted-foreground">
              {t.issued} {formatDate(inv.issueDate)}
            </p>
            <p className="text-muted-foreground">
              {t.due} {formatDate(inv.dueDate)}
            </p>
          </div>
        </div>

        <div className="mt-8 text-sm">
          <p className="text-muted-foreground text-xs uppercase">{t.billTo}</p>
          <p className="font-medium">{inv.client.company || inv.client.name}</p>
          {inv.client.company ? <p>{inv.client.name}</p> : null}
          {inv.client.email ? <p className="text-muted-foreground">{inv.client.email}</p> : null}
          {inv.client.country ? (
            <p className="text-muted-foreground">{inv.client.country}</p>
          ) : null}
        </div>

        <div className="mt-8 overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead className="text-muted-foreground border-b text-left text-xs uppercase">
              <tr>
                <th className="py-2 font-medium">{t.line.description}</th>
                <th className="w-16 py-2 text-right font-medium">{t.line.qty}</th>
                <th className="w-32 py-2 text-right font-medium">{t.line.unit}</th>
                <th className="w-32 py-2 text-right font-medium">{t.line.amount}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {inv.items.map((item) => (
                <tr key={item.id}>
                  <td className="py-2.5 pr-3">
                    {item.description}
                    {item.projectId && item.projectTitle !== item.description ? (
                      <Link
                        href={`/projects/${item.projectId}`}
                        className="text-muted-foreground block text-xs hover:underline"
                      >
                        {item.projectTitle}
                      </Link>
                    ) : null}
                  </td>
                  <td className="py-2.5 text-right tabular-nums">{formatQty(item.qtyMilli)}</td>
                  <td className="py-2.5 text-right tabular-nums">
                    {formatMoney(BigInt(item.unit), c)}
                  </td>
                  <td className="py-2.5 text-right tabular-nums">
                    {formatMoney(BigInt(item.amount), c)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <dl className="mt-4 ml-auto grid max-w-xs grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm tabular-nums">
          <dt className="text-muted-foreground">{t.subtotal}</dt>
          <dd className="text-right">{formatMoney(BigInt(inv.subtotal), c)}</dd>
          {inv.taxBp > 0 ? (
            <>
              <dt className="text-muted-foreground">
                {fill(t.tax, {
                  label: inv.taxLabel ?? t.taxDefault,
                  percent: formatPercentBp(inv.taxBp),
                })}
              </dt>
              <dd className="text-right">{formatMoney(BigInt(inv.tax), c)}</dd>
            </>
          ) : null}
          <dt className="border-t pt-1.5 font-semibold">
            {t.total} ({c})
          </dt>
          <dd className="border-t pt-1.5 text-right font-semibold">{formatMoney(total, c)}</dd>
          {paid > 0n ? (
            <>
              <dt className="text-muted-foreground">{t.paid}</dt>
              <dd className="text-right">−{formatMoney(paid, c)}</dd>
              <dt className="font-medium">{t.balance}</dt>
              <dd className="text-right font-medium">
                {formatMoney(balance > 0n ? balance : 0n, c)}
              </dd>
            </>
          ) : null}
          {c !== "BDT" ? (
            <dd className="text-muted-foreground col-span-2 pt-1 text-right text-xs">
              {fill(t.totalBdt, { rate: inv.rateToBdt })}:{" "}
              {formatMoney(BigInt(inv.totalBdt), "BDT")}
            </dd>
          ) : null}
        </dl>

        {inv.notes ? <p className="mt-8 text-sm whitespace-pre-line">{inv.notes}</p> : null}
        {inv.paymentProfile ? (
          <div className="bg-muted/40 mt-6 rounded-lg p-4 text-sm">
            <p className="text-muted-foreground mb-1 text-xs uppercase">{t.payTo}</p>
            <p className="whitespace-pre-line">{inv.paymentProfile.instructions}</p>
          </div>
        ) : null}
      </article>

      <section className="space-y-2">
        <h2 className="font-medium">{t.paymentsTitle}</h2>
        {inv.payments.length ? (
          <ul className="divide-y rounded-xl border text-sm">
            {inv.payments.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
              >
                <span>
                  {formatDate(p.receivedOn)}
                  {p.method ? <span className="text-muted-foreground"> · {p.method}</span> : null}
                </span>
                <span className="tabular-nums">
                  {formatMoney(BigInt(p.gross), c)}
                  <span className="text-muted-foreground">
                    {" "}
                    → {formatMoney(BigInt(p.netBdt), "BDT")}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">{t.noPayments}</p>
        )}
      </section>
    </div>
  );
}
