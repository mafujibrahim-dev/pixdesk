/** Invoice maths: quantities, line amounts, VAT, numbering and "overdue". Pure, all bigint. */
import { divRound } from "./fx";

/** "1.5" → 1500 (thousandths). Up to 3 decimals, above 0, at most 1,000,000. */
export function parseQty(input: string): number {
  const match = /^(\d{1,7})(?:\.(\d{1,3}))?$/.exec(input.trim().replace(/,/g, ""));
  if (!match) throw new Error(`Not a valid quantity: "${input}"`);
  const milli = Number(match[1]) * 1000 + Number((match[2] ?? "").padEnd(3, "0"));
  if (milli <= 0 || milli > 1_000_000_000) throw new Error("Quantity out of range");
  return milli;
}

/** 1500 → "1.5" */
export function formatQty(milli: number): string {
  const whole = Math.trunc(milli / 1000);
  const frac = String(milli % 1000)
    .padStart(3, "0")
    .replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : String(whole);
}

/** Quantity × unit price, rounded half-up to the minor unit. */
export function lineAmount(qtyMilli: number, unitMinor: bigint): bigint {
  return divRound(BigInt(qtyMilli) * unitMinor, 1000n);
}

/** Subtotal of the lines, tax on the subtotal (basis points), and the total. */
export function invoiceTotals(lines: { qtyMilli: number; unitMinor: bigint }[], taxBp: number) {
  const subtotal = lines.reduce((sum, l) => sum + lineAmount(l.qtyMilli, l.unitMinor), 0n);
  const tax = taxBp > 0 ? divRound(subtotal * BigInt(taxBp), 10_000n) : 0n;
  return { subtotal, tax, total: subtotal + tax };
}

/** PIX-2027-001: the counter restarts every year; past 999 it just grows. */
export function invoiceNumber(prefix: string, year: number, n: number): string {
  return `${prefix}-${year}-${String(n).padStart(3, "0")}`;
}

/** Overdue is worked out, never stored: sent or part-paid, and due before today (Dhaka day). */
export function isOverdue(status: string, dueDate: string, today: string): boolean {
  return (status === "sent" || status === "partially_paid") && dueDate < today;
}

/** Status shown to the user, with "overdue" folded in. */
export function displayStatus(status: string, dueDate: string, today: string): string {
  return isOverdue(status, dueDate, today) ? "overdue" : status;
}

/** Tabs on the invoice list. */
export const INVOICE_FILTERS = ["all", "open", "overdue", "draft", "paid", "void"] as const;
export type InvoiceFilter = (typeof INVOICE_FILTERS)[number];

/** What's still owed on sent and part-paid invoices, per currency, plus how many are overdue. */
export function receivables(
  rows: { status: string; dueDate: string; currency: string; total: string; paid: string }[],
  today: string,
): { byCurrency: { currency: string; minor: bigint }[]; overdue: number; open: number } {
  const map = new Map<string, bigint>();
  let overdue = 0;
  let open = 0;
  for (const r of rows) {
    if (r.status !== "sent" && r.status !== "partially_paid") continue;
    const due = BigInt(r.total) - BigInt(r.paid);
    if (due <= 0n) continue;
    open++;
    map.set(r.currency, (map.get(r.currency) ?? 0n) + due);
    if (isOverdue(r.status, r.dueDate, today)) overdue++;
  }
  return {
    byCurrency: [...map].map(([currency, minor]) => ({ currency, minor })),
    overdue,
    open,
  };
}

/** Highest sequence number in use for `prefix` and `year` (PIX-2027-004 → 4), or 0. */
export function highestSeq(numbers: string[], prefix: string, year: number): number {
  const head = `${prefix}-${year}-`;
  let max = 0;
  for (const n of numbers) {
    if (!n.startsWith(head)) continue;
    const seq = Number(n.slice(head.length));
    if (Number.isInteger(seq) && seq > max) max = seq;
  }
  return max;
}
