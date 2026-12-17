import "server-only";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import type { z } from "zod";
import { formatRate, parseRate, settle } from "@/lib/fx";
import { fill, messages } from "@/lib/i18n";
import { formatMoney, parseToMinor, type Currency } from "@/lib/money";
import { dueRuns, firstRepeat } from "@/lib/recurring";
import { todayKey } from "@/lib/time";
import type { EXPENSE_CATEGORIES, expenseInput } from "@/lib/validation/money";
import { db, live, logActivity, notificationsStale, schema as s, UserError, type Tx } from "./core";
import { getRate, reportingCurrency } from "./fx";

const x = s.expenses;
const t = messages.expenses;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export type ExpenseRow = {
  id: string;
  description: string;
  category: ExpenseCategory;
  spentOn: string;
  amount: string;
  currency: Currency;
  amountBdt: string;
  rateToBdt: string;
  rateToReporting: string;
  reportingCurrency: Currency;
  rateManual: boolean;
  clientId: string | null;
  clientName: string | null;
  projectId: string | null;
  projectTitle: string | null;
  repeatsMonthly: boolean;
  nextOn: string | null;
  repeatOfId: string | null;
  note: string | null;
};

export type ExpenseFilters = { from?: string; to?: string; clientId?: string; category?: string };

export async function listExpenses(ownerId: string, f: ExpenseFilters = {}): Promise<ExpenseRow[]> {
  const rows = await db
    .select({
      row: x,
      clientName: s.clients.name,
      projectTitle: s.projects.title,
    })
    .from(x)
    .leftJoin(s.clients, eq(s.clients.id, x.clientId))
    .leftJoin(s.projects, eq(s.projects.id, x.projectId))
    .where(
      and(
        live(x, ownerId),
        f.from ? gte(x.spentOn, f.from) : undefined,
        f.to ? lte(x.spentOn, f.to) : undefined,
        f.clientId ? eq(x.clientId, f.clientId) : undefined,
        f.category ? eq(x.category, f.category as ExpenseCategory) : undefined,
      ),
    )
    .orderBy(desc(x.spentOn), desc(x.createdAt));
  return rows.map(({ row: e, clientName, projectTitle }) => ({
    id: e.id,
    description: e.description,
    category: e.category,
    spentOn: e.spentOn,
    amount: e.amountMinor.toString(),
    currency: e.currency as Currency,
    amountBdt: e.amountBdtMinor.toString(),
    rateToBdt: formatRate(parseRate(e.rateToBdt)),
    rateToReporting: formatRate(parseRate(e.rateToReporting)),
    reportingCurrency: e.reportingCurrency as Currency,
    rateManual: e.rateManual,
    clientId: e.clientId,
    clientName,
    projectId: e.projectId,
    projectTitle,
    repeatsMonthly: e.repeatsMonthly,
    nextOn: e.nextOn,
    repeatOfId: e.repeatOfId,
    note: e.note,
  }));
}

/** Totals in BDT (each at its own stored rate), overall and per category. */
export function expenseTotals(rows: ExpenseRow[]) {
  const byCategory = new Map<ExpenseCategory, bigint>();
  let totalBdt = 0n;
  for (const r of rows) {
    const bdt = BigInt(r.amountBdt);
    totalBdt += bdt;
    byCategory.set(r.category, (byCategory.get(r.category) ?? 0n) + bdt);
  }
  return {
    totalBdt: totalBdt.toString(),
    count: rows.length,
    byCategory: [...byCategory]
      .sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0))
      .map(([category, minor]) => ({ category, minor: minor.toString() })),
  };
}

async function checkRefs(tx: Tx, ownerId: string, clientId: string, projectId: string) {
  if (clientId) {
    const [c] = await tx
      .select({ id: s.clients.id })
      .from(s.clients)
      .where(and(live(s.clients, ownerId), eq(s.clients.id, clientId)));
    if (!c) throw new UserError(messages.trash.notFound);
  }
  if (projectId) {
    const [p] = await tx
      .select({ clientId: s.projects.clientId })
      .from(s.projects)
      .where(and(live(s.projects, ownerId), eq(s.projects.id, projectId)));
    if (!p) throw new UserError(messages.trash.notFound);
    if (clientId && p.clientId !== clientId) {
      throw new UserError(messages.payments.projectOtherClient);
    }
    return p.clientId;
  }
  return clientId || null;
}

/** Converts an amount at the given rates (an expense is a "gross" with no fees). */
function convert(
  amount: bigint,
  currency: Currency,
  reporting: Currency,
  bdtRate: string,
  repRate: string,
) {
  return settle({
    gross: amount,
    platformFee: 0n,
    withdrawalFee: 0n,
    currency,
    rateToBdt: parseRate(bdtRate),
    reportingCurrency: reporting,
    rateToReporting: parseRate(repRate),
  });
}

export async function saveExpense(ownerId: string, v: z.output<typeof expenseInput>) {
  const currency = v.currency;
  const reporting = await reportingCurrency(ownerId);
  const bdtRate = v.rateToBdt || (await getRate(ownerId, v.spentOn, currency, "BDT"))?.rate;
  const repRate =
    v.rateToReporting || (await getRate(ownerId, v.spentOn, currency, reporting))?.rate;
  if (!bdtRate || !repRate) throw new UserError(messages.payments.rateUnavailable);
  const amount = parseToMinor(v.amount, currency);
  const conv = convert(amount, currency, reporting, bdtRate, repRate);

  return db.transaction(async (tx) => {
    const clientId = await checkRefs(tx, ownerId, v.clientId, v.projectId);
    if (v.repeatsMonthly) await notificationsStale(tx, ownerId);
    let before:
      { amount: bigint; currency: string; repeats: boolean; nextOn: string | null } | undefined;
    if (v.id) {
      [before] = await tx
        .select({
          amount: x.amountMinor,
          currency: x.currency,
          repeats: x.repeatsMonthly,
          nextOn: x.nextOn,
        })
        .from(x)
        .where(and(live(x, ownerId), eq(x.id, v.id)));
      if (!before) throw new UserError(messages.trash.notFound);
    }
    // Keep a repeating expense's schedule when you edit it; start one when you turn repeating on.
    const nextOn = v.repeatsMonthly
      ? before?.repeats && before.nextOn
        ? before.nextOn
        : firstRepeat(v.spentOn, todayKey())
      : null;
    const values = {
      description: v.description,
      category: v.category,
      spentOn: v.spentOn,
      amountMinor: amount,
      currency,
      rateToBdt: currency === "BDT" ? "1" : bdtRate,
      reportingCurrency: reporting,
      rateToReporting: currency === reporting ? "1" : repRate,
      rateManual: currency !== "BDT" && v.rateManual,
      amountBdtMinor: conv.grossBdt,
      amountReportingMinor: conv.grossReporting,
      clientId,
      projectId: v.projectId || null,
      repeatsMonthly: v.repeatsMonthly,
      nextOn,
      note: v.note || null,
    };
    const label = `${v.description}: ${formatMoney(amount, currency)}`;

    if (!v.id || !before) {
      const [row] = await tx
        .insert(x)
        .values({ ownerId, ...values })
        .returning({ id: x.id });
      if (!row) throw new Error("insert failed");
      await logActivity(tx, ownerId, {
        entityType: "expense",
        entityId: row.id,
        action: "created",
        summary: `${messages.activity.kinds.expense} ${label}`,
      });
      return row.id;
    }
    await tx.update(x).set(values).where(eq(x.id, v.id));
    await logActivity(tx, ownerId, {
      entityType: "expense",
      entityId: v.id,
      action: "updated",
      summary: `${messages.activity.kinds.expense} ${v.description}: ${formatMoney(
        before.amount,
        before.currency as Currency,
      )} → ${formatMoney(amount, currency)}`,
    });
    return v.id;
  });
}

/**
 * Logs this month's copy of every repeating expense that is due (catching up on missed months).
 * Same claim-then-create pattern as retainers. Copies use that day's rate, or the original's
 * rate if no rate can be found.
 */
export async function runExpenseRepeats(ownerId: string, today: string) {
  const due = await db
    .select()
    .from(x)
    .where(and(live(x, ownerId), eq(x.repeatsMonthly, true), lte(x.nextOn, today)));
  let created = 0;
  for (const tpl of due) {
    if (!tpl.nextOn) continue;
    const anchor = Number(tpl.spentOn.slice(8, 10));
    const plan = dueRuns(tpl.nextOn, anchor, today);
    const [claimed] = await db
      .update(x)
      .set({ nextOn: plan.nextOn })
      .where(and(eq(x.id, tpl.id), eq(x.nextOn, tpl.nextOn)))
      .returning({ id: x.id });
    if (!claimed) continue;

    const currency = tpl.currency as Currency;
    const reporting = tpl.reportingCurrency as Currency;
    for (const on of plan.runs) {
      const bdtRate =
        currency === "BDT"
          ? "1"
          : ((await getRate(ownerId, on, currency, "BDT"))?.rate ?? tpl.rateToBdt);
      const repRate =
        currency === reporting
          ? "1"
          : ((await getRate(ownerId, on, currency, reporting))?.rate ?? tpl.rateToReporting);
      const conv = convert(tpl.amountMinor, currency, reporting, bdtRate, repRate);
      await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(x)
          .values({
            ownerId,
            description: tpl.description,
            category: tpl.category,
            spentOn: on,
            amountMinor: tpl.amountMinor,
            currency,
            rateToBdt: bdtRate,
            reportingCurrency: reporting,
            rateToReporting: repRate,
            rateManual: false,
            amountBdtMinor: conv.grossBdt,
            amountReportingMinor: conv.grossReporting,
            clientId: tpl.clientId,
            projectId: tpl.projectId,
            repeatsMonthly: false,
            nextOn: null,
            repeatOfId: tpl.id,
            note: tpl.note,
            isDemo: tpl.isDemo,
          })
          .returning({ id: x.id });
        if (row) {
          await logActivity(tx, ownerId, {
            entityType: "expense",
            entityId: row.id,
            action: "created",
            summary: `${messages.activity.kinds.expense} ${tpl.description}: ${fill(t.repeated, {
              amount: formatMoney(tpl.amountMinor, currency),
            })}`,
          });
        }
      });
      created++;
    }
  }
  return created;
}
