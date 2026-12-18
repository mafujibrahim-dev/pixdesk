import { z } from "zod";
import { isRate, parsePercentBp } from "@/lib/fx";
import { messages } from "@/lib/i18n";
import { invoiceTotals, parseQty } from "@/lib/invoice";
import { parseToMinor } from "@/lib/money";
import { todayKey } from "@/lib/time";
import { currency, optAmount, optText, optUrl, optUuid, reqText } from "./common";

const e = messages.errors;
const m = messages.money;

/** "2.5" style percent, 0–100 with up to 2 decimals. */
export const percent = z
  .string()
  .trim()
  .default("0")
  .refine((v) => {
    try {
      parsePercentBp(v || "0");
      return true;
    } catch {
      return false;
    }
  }, m.percentInvalid);

/** "" or an exchange rate like 121.45. */
export const optRate = z
  .string()
  .trim()
  .default("")
  .refine((v) => !v || isRate(v), m.rateInvalid);

export const feeProfileInput = z.object({
  id: z.uuid().optional(),
  name: reqText(60),
  kind: z.enum(["platform", "withdrawal"]),
  percent,
  fixed: optAmount,
});
export type FeeProfileInput = z.input<typeof feeProfileInput>;

export const paymentProfileInput = z.object({
  id: z.uuid().optional(),
  name: reqText(60),
  instructions: reqText(1500),
});
export type PaymentProfileInput = z.input<typeof paymentProfileInput>;

export const toggleInput = z.object({ id: z.uuid(), active: z.boolean() });

export const businessInput = z.object({
  businessName: reqText(120),
  businessEmail: z.union([z.literal(""), z.email(e.email)]).default(""),
  businessWebsite: optUrl,
  businessAddress: optText(500),
  logoUrl: optUrl,
  taxId: optText(60),
  invoicePrefix: z
    .string()
    .trim()
    .regex(/^[A-Z0-9]{1,10}$/, m.prefixInvalid),
  invoiceDueDays: z.coerce.number().int().min(0).max(120),
  /** Working hours per day, for capacity (0.5–16). */
  workHoursPerDay: z.coerce.number().min(0.5).max(16).default(6),
  invoiceFooter: optText(500),
  defaultPaymentProfileId: optUuid,
});
export type BusinessInput = z.input<typeof businessInput>;

/** A required amount above zero. */
export const reqAmount = z
  .string()
  .trim()
  .min(1, e.required)
  .max(20, e.tooLong)
  .refine((v) => {
    try {
      return parseToMinor(v, "USD") > 0n;
    } catch {
      return false;
    }
  }, e.amount);

export const paymentInput = z
  .object({
    id: z.uuid().optional(),
    clientId: z.uuid(m.clientRequired),
    projectId: optUuid,
    invoiceId: optUuid,
    receivedOn: z.iso.date(e.date),
    currency,
    gross: reqAmount,
    platformFeeId: optUuid,
    withdrawalFeeId: optUuid,
    platformFee: optAmount,
    withdrawalFee: optAmount,
    /** Empty: use the day's fetched rate. */
    rateToBdt: optRate,
    rateToReporting: optRate,
    /** True when you typed the BDT rate yourself (e.g. the rate Payoneer gave you). */
    rateManual: z.boolean().default(false),
    method: optText(60),
    note: optText(1000),
  })
  .superRefine((v, ctx) => {
    if (v.receivedOn > todayKey()) {
      ctx.addIssue({ code: "custom", path: ["receivedOn"], message: m.noFuture });
    }
    try {
      const gross = parseToMinor(v.gross, v.currency);
      const pf = v.platformFee ? parseToMinor(v.platformFee, v.currency) : 0n;
      const wf = v.withdrawalFee ? parseToMinor(v.withdrawalFee, v.currency) : 0n;
      if (pf + wf > gross) {
        ctx.addIssue({ code: "custom", path: ["withdrawalFee"], message: m.feesTooHigh });
      }
    } catch {
      // field-level checks already report bad amounts
    }
  });
export type PaymentInput = z.input<typeof paymentInput>;

/** A line's unit price: may be negative for a discount line. */
const unitPrice = z
  .string()
  .trim()
  .min(1, e.required)
  .max(20, e.tooLong)
  .refine((v) => {
    try {
      parseToMinor(v, "USD");
      return true;
    } catch {
      return false;
    }
  }, e.amount);

export const invoiceItemInput = z.object({
  /** Existing line (kept on edit, so what's billed on it stays linked); "" for a new one. */
  id: optUuid,
  projectId: optUuid,
  description: reqText(300),
  qty: z
    .string()
    .trim()
    .min(1, e.required)
    .refine((v) => {
      try {
        parseQty(v);
        return true;
      } catch {
        return false;
      }
    }, m.qtyInvalid),
  unit: unitPrice,
});

export const invoiceInput = z
  .object({
    id: z.uuid().optional(),
    clientId: z.uuid(m.clientRequired),
    currency,
    issueDate: z.iso.date(e.date),
    dueDate: z.iso.date(e.date),
    taxLabel: optText(40),
    taxPercent: percent,
    paymentProfileId: optUuid,
    notes: optText(2000),
    rateToBdt: optRate,
    rateToReporting: optRate,
    rateManual: z.boolean().default(false),
    items: z.array(invoiceItemInput).min(1, m.invoiceNoLines).max(50),
  })
  .superRefine((v, ctx) => {
    if (v.dueDate < v.issueDate) {
      ctx.addIssue({ code: "custom", path: ["dueDate"], message: m.dueBeforeIssue });
    }
    try {
      const total = invoiceTotals(
        v.items.map((i) => ({
          qtyMilli: parseQty(i.qty),
          unitMinor: parseToMinor(i.unit, v.currency),
        })),
        parsePercentBp(v.taxPercent || "0"),
      ).total;
      if (total <= 0n) ctx.addIssue({ code: "custom", path: ["items"], message: m.invoiceZero });
    } catch {
      // line-level checks report bad numbers
    }
  });
export type InvoiceInput = z.input<typeof invoiceInput>;

export const invoiceStatusInput = z.object({
  id: z.uuid(),
  to: z.enum(["sent", "void", "draft"]),
});

export const retainerInput = z.object({
  id: z.uuid().optional(),
  clientId: z.uuid(m.clientRequired),
  projectId: optUuid,
  description: reqText(300),
  amount: reqAmount,
  currency,
  dayOfMonth: z.coerce.number().int().min(1, m.dayRange).max(28, m.dayRange),
  /** First draft invoice date; later ones follow on the day of month. */
  startOn: z.iso.date(e.date),
  paymentProfileId: optUuid,
  active: z.boolean().default(true),
});
export type RetainerInput = z.input<typeof retainerInput>;

export const EXPENSE_CATEGORIES = ["tools", "hosting", "ads", "subscriptions", "other"] as const;

export const expenseInput = z
  .object({
    id: z.uuid().optional(),
    description: reqText(300),
    amount: reqAmount,
    currency,
    spentOn: z.iso.date(e.date),
    category: z.enum(EXPENSE_CATEGORIES),
    clientId: optUuid,
    projectId: optUuid,
    rateToBdt: optRate,
    rateToReporting: optRate,
    rateManual: z.boolean().default(false),
    repeatsMonthly: z.boolean().default(false),
    note: optText(1000),
  })
  .superRefine((v, ctx) => {
    if (v.spentOn > todayKey()) {
      ctx.addIssue({ code: "custom", path: ["spentOn"], message: m.noFuture });
    }
  });
export type ExpenseInput = z.input<typeof expenseInput>;
