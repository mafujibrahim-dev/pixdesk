"use client";

import { MoreHorizontal, Pencil, Plus, Receipt, Repeat, Trash2 } from "lucide-react";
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
import { formatMoney } from "@/lib/money";
import { EXPENSE_CATEGORIES } from "@/lib/validation/money";
import type { ExpenseCategory, ExpenseRow } from "@/server/expenses";
import { ExpenseFormDialog, type ExpenseOptions } from "./expense-form";

const t = messages.expenses;

export function ExpensesView({
  expenses,
  totals,
  options,
  months,
  filters,
  today,
}: {
  expenses: ExpenseRow[];
  totals: {
    totalBdt: string;
    count: number;
    byCategory: { category: ExpenseCategory; minor: string }[];
  };
  options: ExpenseOptions;
  months: [string, string][];
  filters: { month: string; client: string; category: string };
  today: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const remove = useDelete();
  const [form, setForm] = useState<{ expense?: ExpenseRow; clientId?: string } | null>(null);

  // ?new=1&client=… opens the form (Quick add, client page).
  useEffect(() => {
    if (params.get("new") !== "1") return;
    setForm({ clientId: params.get("client") ?? undefined });
    const next = new URLSearchParams(params);
    next.delete("new");
    next.delete("client");
    // Not router.replace: right after a navigation it can stall Next's router queue.
    window.history.replaceState(null, "", `${pathname}${next.size ? `?${next}` : ""}`);
  }, [params, pathname]);

  const setFilter = (key: "month" | "client" | "category", value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false });
  };

  const filtered = Boolean(filters.month || filters.client || filters.category);
  const top = totals.byCategory[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
        <Button onClick={() => setForm({})}>
          <Plus aria-hidden /> {t.add}
        </Button>
      </div>

      {!expenses.length && !filtered ? (
        <EmptyState
          icon={Receipt}
          title={messages.empty.expenses.title}
          body={messages.empty.expenses.body}
          cta={messages.empty.expenses.cta}
          onClick={() => setForm({})}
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
              aria-label={t.filters.category}
              className="w-44"
              value={filters.category}
              onChange={(e) => setFilter("category", e.target.value)}
            >
              <option value="">{t.filters.allCategories}</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t.categories[c]}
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

          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border p-4">
              <dt className="text-muted-foreground text-sm">{t.totals.total}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">
                {formatMoney(BigInt(totals.totalBdt), "BDT")}
              </dd>
              <dd className="text-muted-foreground text-xs">
                {totals.count === 1 ? t.totals.countOne : fill(t.totals.count, { n: totals.count })}
              </dd>
            </div>
            <div className="rounded-xl border p-4">
              <dt className="text-muted-foreground text-sm">{t.totals.top}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">
                {top ? t.categories[top.category] : "—"}
              </dd>
              {top ? (
                <dd className="text-muted-foreground text-xs tabular-nums">
                  {formatMoney(BigInt(top.minor), "BDT")}
                </dd>
              ) : null}
            </div>
          </dl>

          {expenses.length ? (
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[680px] text-sm">
                <thead className="bg-muted/40 text-muted-foreground text-left">
                  <tr>
                    <th className="px-3 py-2 font-medium">{t.table.date}</th>
                    <th className="px-3 py-2 font-medium">{t.table.description}</th>
                    <th className="px-3 py-2 font-medium">{t.table.category}</th>
                    <th className="px-3 py-2 text-right font-medium">{t.table.amount}</th>
                    <th className="px-3 py-2 text-right font-medium">{t.table.bdt}</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {expenses.map((x) => (
                    <tr key={x.id} className="align-top">
                      <td className="px-3 py-2.5 whitespace-nowrap">{formatDate(x.spentOn)}</td>
                      <td className="px-3 py-2.5">
                        <span className="font-medium">{x.description}</span>
                        {x.repeatsMonthly ? (
                          <Badge tone="violet" className="ml-2">
                            <Repeat className="size-3" aria-hidden /> {t.repeatsBadge}
                          </Badge>
                        ) : null}
                        <div className="text-muted-foreground text-xs">
                          {x.clientId ? (
                            <Link href={`/clients/${x.clientId}`} className="hover:underline">
                              {x.clientName}
                            </Link>
                          ) : (
                            t.general
                          )}
                          {x.projectTitle ? ` · ${x.projectTitle}` : null}
                          {x.repeatsMonthly && x.nextOn
                            ? ` · ${fill(t.nextOn, { date: formatDate(x.nextOn) })}`
                            : null}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">{t.categories[x.category]}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {formatMoney(BigInt(x.amount), x.currency)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                        {formatMoney(BigInt(x.amountBdt), "BDT")}
                      </td>
                      <td className="px-1 py-1.5">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`${messages.common.more}: ${x.description}`}
                            >
                              <MoreHorizontal aria-hidden />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => setForm({ expense: x })}>
                              <Pencil /> {messages.common.edit}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              destructive
                              onSelect={() =>
                                remove({ type: "expense", id: x.id, label: x.description })
                              }
                            >
                              <Trash2 /> {messages.common.delete}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  ))}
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

      <ExpenseFormDialog
        open={Boolean(form)}
        onOpenChange={(o) => !o && setForm(null)}
        options={options}
        expense={form?.expense}
        defaultClientId={form?.clientId}
        today={today}
      />
    </div>
  );
}
