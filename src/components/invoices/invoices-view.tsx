"use client";

import { FileText, Plus, Repeat } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/misc";
import { formatDate } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { displayStatus, INVOICE_FILTERS, type InvoiceFilter } from "@/lib/invoice";
import { formatMoney, type Currency } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { InvoiceRow } from "@/server/invoices";
import { InvoiceStatusBadge } from "./status-badge";

const t = messages.invoices;

function matches(row: InvoiceRow, filter: InvoiceFilter, today: string) {
  const shown = displayStatus(row.status, row.dueDate, today);
  switch (filter) {
    case "all":
      return true;
    case "open":
      return row.status === "sent" || row.status === "partially_paid";
    case "overdue":
      return shown === "overdue";
    default:
      return row.status === filter;
  }
}

export function InvoicesView({
  invoices,
  clients,
  filter,
  clientId,
  today,
}: {
  invoices: InvoiceRow[];
  clients: { id: string; name: string }[];
  filter: InvoiceFilter;
  clientId: string;
  today: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value && value !== "all") next.set(key, value);
    else next.delete(key);
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  if (!invoices.length && !clientId) {
    return (
      <div className="space-y-6">
        <Header />
        <EmptyState
          icon={FileText}
          title={messages.empty.invoices.title}
          body={messages.empty.invoices.body}
          cta={messages.empty.invoices.cta}
          href="/invoices/new"
        />
      </div>
    );
  }

  // Outstanding per currency: what's still to pay on sent and part-paid invoices.
  const outstanding = new Map<Currency, bigint>();
  let overdue = 0;
  for (const r of invoices) {
    if (r.status !== "sent" && r.status !== "partially_paid") continue;
    const due = BigInt(r.total) - BigInt(r.paid);
    if (due > 0n) outstanding.set(r.currency, (outstanding.get(r.currency) ?? 0n) + due);
    if (displayStatus(r.status, r.dueDate, today) === "overdue") overdue++;
  }
  const rows = invoices.filter((r) => matches(r, filter, today));

  return (
    <div className="space-y-6">
      <Header />

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border p-4">
          <p className="text-muted-foreground text-sm">{t.outstanding}</p>
          <div className="mt-1 text-xl font-semibold tabular-nums">
            {outstanding.size
              ? [...outstanding].map(([c, minor]) => <div key={c}>{formatMoney(minor, c)}</div>)
              : t.outstandingNone}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setParam("status", "overdue")}
          className={cn(
            "hover:bg-muted/40 rounded-xl border p-4 text-left transition-colors",
            overdue > 0 && "border-red-500/40",
          )}
        >
          <p className="text-muted-foreground text-sm">{t.filters.overdue}</p>
          <p
            className={cn(
              "mt-1 text-xl font-semibold tabular-nums",
              overdue > 0 && "text-red-700 dark:text-red-300",
            )}
          >
            {fill(t.overdueCount, { n: overdue })}
          </p>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <nav aria-label={t.title} className="bg-muted/50 flex flex-wrap gap-1 rounded-lg p-1">
          {INVOICE_FILTERS.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setParam("status", key)}
              className={cn(
                "rounded-md px-3 py-1 text-sm transition-colors",
                filter === key
                  ? "bg-background font-medium shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.filters[key]}
            </button>
          ))}
        </nav>
        <Select
          aria-label={t.filters.client}
          className="w-52"
          value={clientId}
          onChange={(e) => setParam("client", e.target.value)}
        >
          <option value="">{t.filters.allClients}</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>

      {rows.length ? (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-muted/40 text-muted-foreground text-left">
              <tr>
                <th className="px-3 py-2 font-medium">{t.table.number}</th>
                <th className="px-3 py-2 font-medium">{t.table.client}</th>
                <th className="px-3 py-2 font-medium">{t.table.issued}</th>
                <th className="px-3 py-2 font-medium">{t.table.due}</th>
                <th className="px-3 py-2 text-right font-medium">{t.table.total}</th>
                <th className="px-3 py-2 text-right font-medium">{t.table.toPay}</th>
                <th className="px-3 py-2 font-medium">{t.table.status}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => {
                const due = BigInt(r.total) - BigInt(r.paid);
                const open = r.status === "sent" || r.status === "partially_paid";
                return (
                  <tr key={r.id} className="hover:bg-muted/30">
                    <td className="px-3 py-2.5 font-medium">
                      <Link href={`/invoices/${r.id}`} className="hover:underline">
                        {r.number}
                      </Link>
                    </td>
                    <td className="px-3 py-2.5">{r.clientName}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{formatDate(r.issueDate)}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{formatDate(r.dueDate)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {formatMoney(BigInt(r.total), r.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {open && due > 0n ? formatMoney(due, r.currency) : "—"}
                    </td>
                    <td className="px-3 py-2.5">
                      <InvoiceStatusBadge status={displayStatus(r.status, r.dueDate, today)} />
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
    </div>
  );
}

function Header() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
      <div className="flex gap-2">
        <Button asChild variant="outline">
          <Link href="/invoices/retainers">
            <Repeat aria-hidden /> {t.retainersLink}
          </Link>
        </Button>
        <Button asChild>
          <Link href="/invoices/new">
            <Plus aria-hidden /> {t.add}
          </Link>
        </Button>
      </div>
    </div>
  );
}
