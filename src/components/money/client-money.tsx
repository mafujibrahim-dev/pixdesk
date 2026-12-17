import { FileText, Receipt, Wallet } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { fill, messages } from "@/lib/i18n";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { ClientMoney as Money } from "@/server/money-summary";

const t = messages.clientPage.money;

/** Lifetime value, due and profit on the client page. Server component. */
export function ClientMoney({ clientId, money: m }: { clientId: string; money: Money }) {
  const rep = m.reportingCurrency;
  const both = (bdt: string, reporting: string) =>
    rep === "BDT"
      ? formatMoney(BigInt(bdt), "BDT")
      : `${formatMoney(BigInt(bdt), "BDT")} · ${formatMoney(BigInt(reporting), rep)}`;
  const profitNegative = BigInt(m.profitBdt) < 0n;

  return (
    <section className="space-y-3" aria-labelledby="client-money-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="client-money-title" className="font-semibold">
          {t.title}
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href={`/payments?new=1&client=${clientId}`}>
              <Wallet aria-hidden /> {t.logPayment}
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={`/invoices/new?client=${clientId}`}>
              <FileText aria-hidden /> {t.newInvoice}
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={`/expenses?new=1&client=${clientId}`}>
              <Receipt aria-hidden /> {t.addExpense}
            </Link>
          </Button>
        </div>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label={t.lifetime} hint={t.lifetimeHint}>
          {m.payments ? both(m.netBdt, m.netReporting) : "—"}
        </Tile>
        <Tile
          label={t.paid}
          hint={
            m.payments === 1
              ? t.paymentsOne
              : m.payments
                ? fill(t.payments, { n: m.payments })
                : t.none
          }
        >
          {m.gross.length
            ? m.gross.map((g) => (
                <div key={g.currency}>{formatMoney(BigInt(g.minor), g.currency)}</div>
              ))
            : "—"}
        </Tile>
        <Tile
          label={t.due}
          hint={m.overdue ? fill(t.overdue, { n: m.overdue }) : undefined}
          alert={m.overdue > 0}
          href={m.due.length ? `/invoices?client=${clientId}&status=open` : undefined}
        >
          {m.due.length
            ? m.due.map((d) => (
                <div key={d.currency}>{formatMoney(BigInt(d.minor), d.currency)}</div>
              ))
            : t.nothingDue}
        </Tile>
        <Tile
          label={t.profit}
          hint={`${t.profitHint}${
            BigInt(m.expensesBdt) > 0n
              ? ` (${t.expenses}: ${formatMoney(BigInt(m.expensesBdt), "BDT")})`
              : ""
          }`}
          alert={profitNegative}
        >
          {m.payments || BigInt(m.expensesBdt) > 0n ? both(m.profitBdt, m.profitReporting) : "—"}
        </Tile>
      </dl>
    </section>
  );
}

function Tile({
  label,
  hint,
  alert,
  href,
  children,
}: {
  label: string;
  hint?: string;
  alert?: boolean;
  href?: string;
  children: React.ReactNode;
}) {
  const body = (
    <>
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd
        className={cn(
          "mt-1 text-lg font-semibold tabular-nums",
          alert && "text-red-700 dark:text-red-300",
        )}
      >
        {children}
      </dd>
      {hint ? <dd className="text-muted-foreground mt-0.5 text-xs">{hint}</dd> : null}
    </>
  );
  return href ? (
    <Link href={href} className="hover:bg-muted/40 rounded-xl border p-4 transition-colors">
      {body}
    </Link>
  ) : (
    <div className="rounded-xl border p-4">{body}</div>
  );
}
