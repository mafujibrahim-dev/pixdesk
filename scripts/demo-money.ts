/**
 * Demo money for `pnpm db:seed`: ~10 months of payments, invoices in every state, a retainer and
 * expenses, so Analytics and the money screens have something to show. Every row is `is_demo`.
 *
 * Rates are fixed demo snapshots (no network), varied a little per month like real ones.
 * Demo invoices are numbered DEMO-YYYY-NNN and never touch the real invoice counter.
 */
import { and, eq } from "drizzle-orm";
import { parseRate, settle, suggestFees } from "../src/lib/fx";
import { invoiceTotals, lineAmount } from "../src/lib/invoice";
import type { Currency } from "../src/lib/money";
import { firstOnOrAfter } from "../src/lib/recurring";
import { schema as s } from "./lib";
import type { connect } from "./lib";

type Db = ReturnType<typeof connect>["db"];
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** BDT per unit, by month offset (0 = this month, -9 = nine months ago). */
const BDT_PER: Record<Exclude<Currency, "BDT">, number> = { USD: 121.5, GBP: 154.2, EUR: 131.6 };
function rateBdt(c: Currency, monthsAgo: number): string {
  if (c === "BDT") return "1";
  // Taka drifts weaker by ~0.3% a month in the demo.
  return (BDT_PER[c] * (1 + 0.003 * (9 - monthsAgo))).toFixed(4);
}
function rateTo(c: Currency, to: Currency, monthsAgo: number): string {
  if (c === to) return "1";
  return (Number(rateBdt(c, monthsAgo)) / Number(rateBdt(to, monthsAgo))).toFixed(8);
}

const DEFAULT_FEES = [
  { name: "Upwork", kind: "platform" as const, percentBp: 1000 },
  { name: "Fiverr", kind: "platform" as const, percentBp: 2000 },
  { name: "Direct", kind: "platform" as const, percentBp: 0 },
  { name: "Payoneer", kind: "withdrawal" as const, percentBp: 200 },
  { name: "Wise", kind: "withdrawal" as const, percentBp: 50 },
  { name: "Bank transfer", kind: "withdrawal" as const, percentBp: 0 },
];

type Ctx = {
  tx: Tx;
  ownerId: string;
  /** Dhaka date `days` from today. */
  day: (days: number) => string;
  cid: (key: string) => string;
  pid: (title: string) => string;
};

export async function seedMoney({ tx, ownerId, day, cid, pid }: Ctx) {
  const today = day(0);
  const [settings] = await tx
    .select({ rep: s.settings.reportingCurrency })
    .from(s.settings)
    .where(eq(s.settings.ownerId, ownerId));
  const rep = (settings?.rep ?? "USD") as Currency;

  // Fee profiles are the owner's own settings: reuse them, creating the defaults only if none exist.
  let fees = await tx.select().from(s.feeProfiles).where(eq(s.feeProfiles.ownerId, ownerId));
  if (!fees.length) {
    await tx
      .insert(s.feeProfiles)
      .values(DEFAULT_FEES.map((f, i) => ({ ownerId, ...f, sortOrder: i })));
    fees = await tx.select().from(s.feeProfiles).where(eq(s.feeProfiles.ownerId, ownerId));
  }
  const fee = (name: string) => fees.find((f) => f.name === name && !f.deletedAt) ?? null;

  /* Lead history, so win rate and days-to-close have something to measure. */
  const history: [string, number, number | null][] = [
    // key, added (days ago), won/lost (days ago)
    ["harbour", 280, 266],
    ["brightpath", 250, 241],
    ["vogel", 120, 98],
    ["lumen", 70, 55],
    ["northfield", 40, null],
    ["kettle", 20, null],
    ["threads", 200, null],
    ["mesa", 3, null],
  ];
  for (const [key, added, decided] of history) {
    const [c] = await tx
      .select({ stage: s.clients.stage })
      .from(s.clients)
      .where(eq(s.clients.id, cid(key)));
    const at = (d: number) => new Date(`${day(-d)}T06:00:00Z`);
    await tx
      .update(s.clients)
      .set({
        createdAt: at(added),
        wonAt: c?.stage === "won" && decided !== null ? at(decided) : null,
        lostAt: c?.stage === "lost" && decided !== null ? at(decided) : null,
      })
      .where(eq(s.clients.id, cid(key)));
  }

  /* Invoices */
  let n = 0;
  const year = today.slice(0, 4);
  async function invoice(v: {
    client: string;
    project?: string;
    currency: Currency;
    status: "draft" | "sent" | "partially_paid" | "paid";
    issued: number; // days ago
    dueIn: number; // days after issue
    lines: [string, number, number][]; // description, qty, unit (major)
    taxBp?: number;
    taxLabel?: string;
    retainerId?: string;
  }) {
    const monthsAgo = Math.round(v.issued / 30);
    const lines = v.lines.map(([description, qty, unit], i) => ({
      description,
      qtyMilli: qty * 1000,
      unitMinor: BigInt(Math.round(unit * 100)),
      sortOrder: i,
    }));
    const totals = invoiceTotals(lines, v.taxBp ?? 0);
    const bdt = rateBdt(v.currency, monthsAgo);
    const toRep = rateTo(v.currency, rep, monthsAgo);
    const conv = settle({
      gross: totals.total,
      platformFee: 0n,
      withdrawalFee: 0n,
      currency: v.currency,
      rateToBdt: parseRate(bdt),
      reportingCurrency: rep,
      rateToReporting: parseRate(toRep),
    });
    n++;
    const row = { id: crypto.randomUUID(), total: totals.total };
    await tx.insert(s.invoices).values({
      id: row.id,
      ownerId,
      number: `DEMO-${year}-${String(n).padStart(3, "0")}`,
      clientId: cid(v.client),
      retainerId: v.retainerId ?? null,
      currency: v.currency,
      status: v.status,
      issueDate: day(-v.issued),
      dueDate: day(-v.issued + v.dueIn),
      taxLabel: v.taxLabel ?? null,
      taxBp: v.taxBp ?? 0,
      subtotalMinor: totals.subtotal,
      taxMinor: totals.tax,
      totalMinor: totals.total,
      rateToBdt: bdt,
      reportingCurrency: rep,
      rateToReporting: toRep,
      totalBdtMinor: conv.grossBdt,
      totalReportingMinor: conv.grossReporting,
      sentAt: v.status === "draft" ? null : new Date(`${day(-v.issued)}T08:00:00Z`),
      isDemo: true,
    });
    const projectId = v.project ? pid(v.project) : null;
    await tx.insert(s.invoiceItems).values(
      lines.map((l) => ({
        ownerId,
        invoiceId: row.id,
        projectId,
        description: l.description,
        qtyMilli: l.qtyMilli,
        unitMinor: l.unitMinor,
        amountMinor: lineAmount(l.qtyMilli, l.unitMinor),
        sortOrder: l.sortOrder,
      })),
    );
    return row.id;
  }

  /* Payments */
  let payments = 0;
  async function payment(v: {
    client: string;
    project?: string;
    invoiceId?: string;
    currency: Currency;
    gross: number; // major units
    daysAgo: number;
    platform: string;
    withdrawal: string;
    method: string;
  }) {
    const monthsAgo = Math.round(v.daysAgo / 30);
    const pf = fee(v.platform);
    const wf = fee(v.withdrawal);
    const gross = BigInt(Math.round(v.gross * 100));
    const rule = (f: typeof pf) => ({
      percentBp: f?.percentBp ?? 0,
      fixedMinor: f?.fixedMinor ?? 0n,
    });
    const { platformFee, withdrawalFee } = suggestFees(gross, rule(pf), rule(wf));
    const bdt = rateBdt(v.currency, monthsAgo);
    const toRep = rateTo(v.currency, rep, monthsAgo);
    const conv = settle({
      gross,
      platformFee,
      withdrawalFee,
      currency: v.currency,
      rateToBdt: parseRate(bdt),
      reportingCurrency: rep,
      rateToReporting: parseRate(toRep),
    });
    await tx.insert(s.payments).values({
      ownerId,
      clientId: cid(v.client),
      projectId: v.project ? pid(v.project) : null,
      invoiceId: v.invoiceId ?? null,
      receivedOn: day(-v.daysAgo),
      currency: v.currency,
      grossMinor: gross,
      platformFeeMinor: platformFee,
      withdrawalFeeMinor: withdrawalFee,
      netMinor: conv.net,
      platformFeeId: pf?.id ?? null,
      withdrawalFeeId: wf?.id ?? null,
      rateToBdt: bdt,
      reportingCurrency: rep,
      rateToReporting: toRep,
      grossBdtMinor: conv.grossBdt,
      netBdtMinor: conv.netBdt,
      grossReportingMinor: conv.grossReporting,
      netReportingMinor: conv.netReporting,
      method: v.method,
      isDemo: true,
    });
    payments++;
  }

  // Harbour & Co: earlier Upwork jobs (GBP, paid out via Payoneer), plus the current GTM job.
  for (const [daysAgo, gross, what] of [
    [262, 380, "Shopify GA4 fix"],
    [205, 450, "Meta Pixel + CAPI"],
    [140, 320, "Consent mode v2"],
  ] as const) {
    const id = await invoice({
      client: "harbour",
      currency: "GBP",
      status: "paid",
      issued: daysAgo + 7,
      dueIn: 14,
      lines: [[what, 1, gross]],
    });
    await payment({
      client: "harbour",
      invoiceId: id,
      currency: "GBP",
      gross,
      daysAgo,
      platform: "Upwork",
      withdrawal: "Payoneer",
      method: "Upwork → Payoneer",
    });
  }
  // The current GTM project: sent, not yet due.
  await invoice({
    client: "harbour",
    project: "GTM + GA4 setup",
    currency: "GBP",
    status: "sent",
    issued: 4,
    dueIn: 14,
    lines: [["GTM + GA4 setup", 1, 650]],
  });

  // Brightpath Solar: monthly Upwork work since spring, then the CAPI project (half paid, overdue).
  for (let m = 8; m >= 1; m--) {
    await payment({
      client: "brightpath",
      currency: "USD",
      gross: m % 3 === 0 ? 900 : 600,
      daysAgo: m * 30 + 3,
      platform: "Upwork",
      withdrawal: "Payoneer",
      method: "Upwork → Payoneer",
    });
  }
  const capiInvoice = await invoice({
    client: "brightpath",
    project: "Meta CAPI server-side (Stape)",
    currency: "USD",
    status: "partially_paid",
    issued: 16,
    dueIn: 14,
    lines: [
      ["Stape sGTM container + Meta CAPI", 1, 900],
      ["Lead quality events (hours)", 6, 50],
    ],
  });
  await payment({
    client: "brightpath",
    project: "Meta CAPI server-side (Stape)",
    invoiceId: capiInvoice,
    currency: "USD",
    gross: 600,
    daysAgo: 10,
    platform: "Direct",
    withdrawal: "Wise",
    method: "Wise",
  });

  // Vogel Outdoor: the audit, invoiced with German VAT reverse charge noted, paid direct via Wise.
  const auditInvoice = await invoice({
    client: "vogel",
    project: "Google Ads audit",
    currency: "EUR",
    status: "paid",
    issued: 25,
    dueIn: 14,
    lines: [["Google Ads account audit", 1, 450]],
  });
  await payment({
    client: "vogel",
    project: "Google Ads audit",
    invoiceId: auditInvoice,
    currency: "EUR",
    gross: 450,
    daysAgo: 12,
    platform: "Direct",
    withdrawal: "Wise",
    method: "Wise",
  });

  // Dhaka Threads: a small local job in taka, paid by bank transfer; a second one is overdue.
  await payment({
    client: "threads",
    currency: "BDT",
    gross: 25000,
    daysAgo: 150,
    platform: "Direct",
    withdrawal: "Bank transfer",
    method: "bKash / bank",
  });
  await invoice({
    client: "threads",
    currency: "BDT",
    status: "sent",
    issued: 40,
    dueIn: 15,
    lines: [["Meta Pixel health check", 1, 15000]],
  });

  // A Fiverr job for Lukas earlier in the year.
  await payment({
    client: "vogel",
    currency: "EUR",
    gross: 180,
    daysAgo: 95,
    platform: "Fiverr",
    withdrawal: "Payoneer",
    method: "Fiverr → Payoneer",
  });

  /* Retainer: Google Ads management for Brightpath, $800 on the 1st, starting next month. */
  const ret = { id: crypto.randomUUID() };
  await tx.insert(s.retainers).values({
    id: ret.id,
    ownerId,
    clientId: cid("brightpath"),
    projectId: pid("Google Ads management"),
    description: "Google Ads management (monthly)",
    amountMinor: 80000n,
    currency: "USD",
    dayOfMonth: 1,
    nextOn: firstOnOrAfter(day(1), 1),
    isDemo: true,
  });

  /* Expenses */
  const expense = async (v: {
    description: string;
    category: "tools" | "hosting" | "ads" | "subscriptions" | "other";
    currency: Currency;
    amount: number;
    daysAgo: number;
    client?: string;
    repeats?: boolean;
  }) => {
    const monthsAgo = Math.round(v.daysAgo / 30);
    const amount = BigInt(Math.round(v.amount * 100));
    const bdt = rateBdt(v.currency, monthsAgo);
    const toRep = rateTo(v.currency, rep, monthsAgo);
    const conv = settle({
      gross: amount,
      platformFee: 0n,
      withdrawalFee: 0n,
      currency: v.currency,
      rateToBdt: parseRate(bdt),
      reportingCurrency: rep,
      rateToReporting: parseRate(toRep),
    });
    const spentOn = day(-v.daysAgo);
    await tx.insert(s.expenses).values({
      ownerId,
      description: v.description,
      category: v.category,
      spentOn,
      amountMinor: amount,
      currency: v.currency,
      rateToBdt: bdt,
      reportingCurrency: rep,
      rateToReporting: toRep,
      amountBdtMinor: conv.grossBdt,
      amountReportingMinor: conv.grossReporting,
      clientId: v.client ? cid(v.client) : null,
      repeatsMonthly: Boolean(v.repeats),
      // The repeating one's next copy is next month on the same day.
      nextOn: v.repeats ? firstOnOrAfter(day(1), Number(spentOn.slice(8, 10))) : null,
      isDemo: true,
    });
  };
  // Monthly Stape server for Brightpath: past copies plus the repeating one (this month).
  for (let m = 5; m >= 1; m--) {
    await expense({
      description: "Stape server",
      category: "hosting",
      currency: "USD",
      amount: 20,
      daysAgo: m * 30,
      client: "brightpath",
    });
  }
  await expense({
    description: "Stape server",
    category: "hosting",
    currency: "USD",
    amount: 20,
    daysAgo: 2,
    client: "brightpath",
    repeats: true,
  });
  await expense({
    description: "Google Workspace",
    category: "subscriptions",
    currency: "USD",
    amount: 7,
    daysAgo: 5,
    repeats: true,
  });
  await expense({
    description: "Looker Studio connector",
    category: "tools",
    currency: "USD",
    amount: 39,
    daysAgo: 60,
  });
  await expense({
    description: "Test ad budget (Meta)",
    category: "ads",
    currency: "BDT",
    amount: 3000,
    daysAgo: 35,
    client: "threads",
  });
  await expense({
    description: "Screaming Frog licence",
    category: "tools",
    currency: "GBP",
    amount: 199,
    daysAgo: 200,
  });

  return { payments, invoices: n, retainers: 1 };
}

/** Removes demo money rows (they may hang off real clients, so delete by flag, not by client). */
export async function removeDemoMoney(tx: Tx, ownerId: string) {
  const ids = async (t: typeof s.payments | typeof s.retainers | typeof s.expenses) =>
    tx
      .select({ id: t.id })
      .from(t)
      .where(and(eq(t.ownerId, ownerId), eq(t.isDemo, true)));
  const p = await ids(s.payments);
  await tx
    .delete(s.payments)
    .where(and(eq(s.payments.ownerId, ownerId), eq(s.payments.isDemo, true)));
  const inv = await tx
    .select({ id: s.invoices.id })
    .from(s.invoices)
    .where(and(eq(s.invoices.ownerId, ownerId), eq(s.invoices.isDemo, true)));
  for (const { id } of inv) await tx.delete(s.invoiceItems).where(eq(s.invoiceItems.invoiceId, id));
  await tx
    .delete(s.invoices)
    .where(and(eq(s.invoices.ownerId, ownerId), eq(s.invoices.isDemo, true)));
  const r = await ids(s.retainers);
  await tx
    .delete(s.retainers)
    .where(and(eq(s.retainers.ownerId, ownerId), eq(s.retainers.isDemo, true)));
  const e = await ids(s.expenses);
  await tx
    .delete(s.expenses)
    .where(and(eq(s.expenses.ownerId, ownerId), eq(s.expenses.isDemo, true)));
  return {
    ids: [...p, ...inv, ...r, ...e].map((x) => x.id),
    payments: p.length,
    invoices: inv.length,
  };
}
