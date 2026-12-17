import { and, asc } from "drizzle-orm";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ExpensesView } from "@/components/expenses/expenses-view";
import { requireOwner } from "@/lib/auth/session";
import { isMonth, monthRange, recentMonths } from "@/lib/date-range";
import { messages } from "@/lib/i18n";
import { todayKey } from "@/lib/time";
import { EXPENSE_CATEGORIES } from "@/lib/validation/money";
import { db, live, schema as s } from "@/server/core";
import { expenseTotals, listExpenses } from "@/server/expenses";
import { reportingCurrency } from "@/server/fx";

export const metadata: Metadata = { title: messages.expenses.title };

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; client?: string; category?: string }>;
}) {
  const owner = await requireOwner();
  const sp = await searchParams;
  const month = isMonth(sp.month) ? sp.month : "";
  const client = sp.client && /^[0-9a-f-]{36}$/i.test(sp.client) ? sp.client : "";
  const category = (EXPENSE_CATEGORIES as readonly string[]).includes(sp.category ?? "")
    ? (sp.category as string)
    : "";
  const today = todayKey();
  const [expenses, clients, projects, reporting] = await Promise.all([
    listExpenses(owner.id, {
      ...(month ? monthRange(month) : {}),
      clientId: client || undefined,
      category: category || undefined,
    }),
    db
      .select({ id: s.clients.id, name: s.clients.name })
      .from(s.clients)
      .where(live(s.clients, owner.id))
      .orderBy(asc(s.clients.name)),
    db
      .select({ id: s.projects.id, title: s.projects.title, clientId: s.projects.clientId })
      .from(s.projects)
      .where(and(live(s.projects, owner.id)))
      .orderBy(asc(s.projects.title)),
    reportingCurrency(owner.id),
  ]);
  return (
    <div className="mx-auto w-full max-w-6xl">
      <Suspense>
        <ExpensesView
          expenses={expenses}
          totals={expenseTotals(expenses)}
          options={{ clients, projects, reportingCurrency: reporting }}
          months={recentMonths(today, 24)}
          filters={{ month, client, category }}
          today={today}
        />
      </Suspense>
    </div>
  );
}
