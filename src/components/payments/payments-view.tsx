"use client";

import { MoreHorizontal, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { useDelete } from "@/components/use-delete";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge, Select } from "@/components/ui/misc";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { formatMoney, type Currency } from "@/lib/money";
import type { PaymentFormOptions, PaymentRow } from "@/server/payments";
import { PaymentFormDialog, type PaymentDefaults } from "./payment-form";

const t = messages.payments;

export type PaymentTotals = {
  gross: { currency: Currency; minor: string }[];
  netBdt: string;
  feesBdt: string;
  count: number;
};

export function PaymentsView({
  payments,
  totals,
  options,
  months,
  filters,
  today,
}: {
  payments: PaymentRow[];
  totals: PaymentTotals;
  options: PaymentFormOptions;
  /** [value "YYYY-MM", label] newest first. */
  months: [string, string][];
  filters: { month: string; client: string };
  today: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const remove = useDelete();
  const [form, setForm] = useState<{ payment?: PaymentRow; defaults?: PaymentDefaults } | null>(
    null,
  );

  // ?new=1&client=…&project=…&invoice=… opens the form (from Quick add, a client or an invoice).
  useEffect(() => {
    if (params.get("new") !== "1") return;
    setForm({
      defaults: {
        clientId: params.get("client") ?? undefined,
        projectId: params.get("project") ?? undefined,
        invoiceId: params.get("invoice") ?? undefined,
      },
    });
    const next = new URLSearchParams(params);
    for (const k of ["new", "client", "project", "invoice"]) next.delete(k);
    // The browser's own history, not router.replace: right after a navigation from another page,
    // router.replace can stall Next's router queue, and server actions (the rate lookup) wait behind it.
    window.history.replaceState(null, "", `${pathname}${next.size ? `?${next}` : ""}`);
  }, [params, pathname]);

  const setFilter = (key: "month" | "client", value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  const filtered = Boolean(filters.month || filters.client);
  const label = (p: PaymentRow) => `${formatMoney(BigInt(p.gross), p.currency)} · ${p.clientName}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
        <Button onClick={() => setForm({})}>
          <Plus aria-hidden /> {t.add}
        </Button>
      </div>

      {!payments.length && !filtered ? (
        <EmptyState
          icon={Wallet}
          title={messages.empty.payments.title}
          body={messages.empty.payments.body}
          cta={messages.empty.payments.cta}
          href="/payments?new=1"
        />
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <Select
              aria-label={t.filters.month}
              className="w-44"
              value={filters.month}
              onChange={(e) => setFilter("month", e.target.value)}
            >
              <option value="">{t.filters.allTime}</option>
              {months.map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </Select>
            <Select
              aria-label={t.filters.client}
              className="w-52"
              value={filters.client}
              onChange={(e) => setFilter("client", e.target.value)}
            >
              <option value="">{t.filters.allClients}</option>
              {options.clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>

          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border p-4">
              <dt className="text-muted-foreground text-sm">{t.totals.netBdt}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">
                {formatMoney(BigInt(totals.netBdt), "BDT")}
              </dd>
              <dd className="text-muted-foreground text-xs">
                {fill(t.totals.count, { n: totals.count })}
              </dd>
            </div>
            <div className="rounded-xl border p-4">
              <dt className="text-muted-foreground text-sm">{t.totals.gross}</dt>
              <dd className="mt-1 space-y-0.5 text-lg font-semibold tabular-nums">
                {totals.gross.length
                  ? totals.gross.map((g) => (
                      <div key={g.currency}>{formatMoney(BigInt(g.minor), g.currency)}</div>
                    ))
                  : "—"}
              </dd>
            </div>
            <div className="rounded-xl border p-4">
              <dt className="text-muted-foreground text-sm">{t.totals.fees}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">
                {formatMoney(BigInt(totals.feesBdt), "BDT")}
              </dd>
            </div>
          </dl>

          {payments.length ? (
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[760px] text-sm">
                <thead className="bg-muted/40 text-muted-foreground text-left">
                  <tr>
                    <th className="px-3 py-2 font-medium">{t.table.date}</th>
                    <th className="px-3 py-2 font-medium">{t.table.client}</th>
                    <th className="px-3 py-2 text-right font-medium">{t.table.gross}</th>
                    <th className="px-3 py-2 text-right font-medium">{t.table.fees}</th>
                    <th className="px-3 py-2 text-right font-medium">{t.table.net}</th>
                    <th className="px-3 py-2 text-right font-medium">{t.table.rate}</th>
                    <th className="px-3 py-2 text-right font-medium">{t.table.netBdt}</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {payments.map((p) => {
                    const fees = BigInt(p.platformFee) + BigInt(p.withdrawalFee);
                    return (
                      <tr key={p.id} className="align-top">
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {formatDate(p.receivedOn)}
                        </td>
                        <td className="px-3 py-2.5">
                          <Link
                            href={`/clients/${p.clientId}`}
                            className="font-medium hover:underline"
                          >
                            {p.clientName}
                          </Link>
                          <div className="text-muted-foreground text-xs">
                            {[
                              p.projectTitle,
                              p.invoiceNumber,
                              p.platformFeeName,
                              p.withdrawalFeeName,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(BigInt(p.gross), p.currency)}
                        </td>
                        <td className="text-muted-foreground px-3 py-2.5 text-right tabular-nums">
                          {fees ? `−${formatMoney(fees, p.currency)}` : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {formatMoney(BigInt(p.net), p.currency)}
                        </td>
                        <td className="text-muted-foreground px-3 py-2.5 text-right tabular-nums">
                          {p.currency === "BDT" ? "—" : p.rateToBdt}
                          {p.rateManual ? (
                            <Badge tone="slate" className="ml-1">
                              {t.manualBadge}
                            </Badge>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                          {formatMoney(BigInt(p.netBdt), "BDT")}
                        </td>
                        <td className="px-1 py-1.5">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                size="icon"
                                variant="ghost"
                                aria-label={`${messages.common.more}: ${label(p)}`}
                              >
                                <MoreHorizontal aria-hidden />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => setForm({ payment: p })}>
                                <Pencil /> {messages.common.edit}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                destructive
                                onSelect={() =>
                                  remove({ type: "payment", id: p.id, label: label(p) })
                                }
                              >
                                <Trash2 /> {messages.common.delete}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-muted-foreground rounded-xl border border-dashed p-8 text-center text-sm">
              {t.emptyFiltered}
            </p>
          )}
        </>
      )}

      <PaymentFormDialog
        open={Boolean(form)}
        onOpenChange={(o) => !o && setForm(null)}
        options={options}
        payment={form?.payment}
        defaults={form?.defaults}
        today={today}
      />
    </div>
  );
}
