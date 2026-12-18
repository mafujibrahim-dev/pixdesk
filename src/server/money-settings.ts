import "server-only";
import { and, asc, eq } from "drizzle-orm";
import type { z } from "zod";
import { formatPercentBp, parsePercentBp, type FeeRule } from "@/lib/fx";
import { messages } from "@/lib/i18n";
import { minorToInput, parseToMinor } from "@/lib/money";
import { normalizeUrl } from "@/lib/validation/common";
import type { businessInput, feeProfileInput, paymentProfileInput } from "@/lib/validation/money";
import { db, live, schema as s, UserError } from "./core";

/** Starting fees (editable in Settings → Money). Platforms change these, so they live in the DB. */
const DEFAULT_FEES = [
  { name: "Upwork", kind: "platform", percentBp: 1000 },
  { name: "Fiverr", kind: "platform", percentBp: 2000 },
  { name: "Direct", kind: "platform", percentBp: 0 },
  { name: "Payoneer", kind: "withdrawal", percentBp: 200 },
  { name: "Wise", kind: "withdrawal", percentBp: 50 },
  { name: "Bank transfer", kind: "withdrawal", percentBp: 0 },
] as const;

export type FeeProfile = {
  id: string;
  name: string;
  kind: "platform" | "withdrawal";
  percentBp: number;
  /** Fixed part in minor units, as a string (bigint doesn't cross to the browser). */
  fixedMinor: string;
  active: boolean;
};

/** Fee profiles, creating the defaults the first time. */
export async function listFeeProfiles(ownerId: string): Promise<FeeProfile[]> {
  const read = () =>
    db
      .select()
      .from(s.feeProfiles)
      .where(live(s.feeProfiles, ownerId))
      .orderBy(asc(s.feeProfiles.kind), asc(s.feeProfiles.sortOrder), asc(s.feeProfiles.name));
  let rows = await read();
  if (!rows.length) {
    await db
      .insert(s.feeProfiles)
      .values(DEFAULT_FEES.map((f, i) => ({ ownerId, ...f, sortOrder: i })))
      .onConflictDoNothing();
    rows = await read();
  }
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    percentBp: r.percentBp,
    fixedMinor: r.fixedMinor.toString(),
    active: r.active,
  }));
}

export function feeRule(p: Pick<FeeProfile, "percentBp" | "fixedMinor"> | undefined): FeeRule {
  return p
    ? { percentBp: p.percentBp, fixedMinor: BigInt(p.fixedMinor) }
    : { percentBp: 0, fixedMinor: 0n };
}

/** Fee profile matching a project's "source platform" text, e.g. "Upwork" → Upwork. */
export function matchPlatform(profiles: FeeProfile[], sourcePlatform: string | null) {
  if (!sourcePlatform) return undefined;
  const key = sourcePlatform.trim().toLowerCase();
  return profiles.find((p) => p.kind === "platform" && p.active && p.name.toLowerCase() === key);
}

export async function saveFeeProfile(ownerId: string, v: z.output<typeof feeProfileInput>) {
  const values = {
    name: v.name,
    kind: v.kind,
    percentBp: parsePercentBp(v.percent || "0"),
    // Fixed fees apply in the payment's own currency; all supported currencies use 2 decimals.
    fixedMinor: v.fixed ? parseToMinor(v.fixed, "USD") : 0n,
  };
  try {
    if (v.id) {
      const [row] = await db
        .update(s.feeProfiles)
        .set(values)
        .where(and(live(s.feeProfiles, ownerId), eq(s.feeProfiles.id, v.id)))
        .returning({ id: s.feeProfiles.id });
      if (!row) throw new UserError(messages.trash.notFound);
      return row.id;
    }
    const [row] = await db
      .insert(s.feeProfiles)
      .values({ ownerId, ...values, sortOrder: 100 })
      .returning({ id: s.feeProfiles.id });
    return row!.id;
  } catch (err) {
    if (isUniqueViolation(err)) throw new UserError(messages.money.feeNameTaken);
    throw err;
  }
}

export async function setFeeActive(ownerId: string, id: string, active: boolean) {
  await db
    .update(s.feeProfiles)
    .set({ active })
    .where(and(live(s.feeProfiles, ownerId), eq(s.feeProfiles.id, id)));
}

export function feeLabel(p: Pick<FeeProfile, "name" | "percentBp" | "fixedMinor">) {
  const fixed = BigInt(p.fixedMinor);
  const parts = [`${formatPercentBp(p.percentBp)}%`];
  if (fixed > 0n) parts.push(`+ ${minorToInput(fixed, "USD")}`);
  return `${p.name} (${parts.join(" ")})`;
}

/* ------------------------------------------------------------------ */
/* Payment instructions                                                */
/* ------------------------------------------------------------------ */

export type PaymentProfile = { id: string; name: string; instructions: string; active: boolean };

export async function listPaymentProfiles(ownerId: string): Promise<PaymentProfile[]> {
  const rows = await db
    .select()
    .from(s.paymentProfiles)
    .where(live(s.paymentProfiles, ownerId))
    .orderBy(asc(s.paymentProfiles.sortOrder), asc(s.paymentProfiles.name));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    instructions: r.instructions,
    active: r.active,
  }));
}

export async function savePaymentProfile(ownerId: string, v: z.output<typeof paymentProfileInput>) {
  if (v.id) {
    const [row] = await db
      .update(s.paymentProfiles)
      .set({ name: v.name, instructions: v.instructions })
      .where(and(live(s.paymentProfiles, ownerId), eq(s.paymentProfiles.id, v.id)))
      .returning({ id: s.paymentProfiles.id });
    if (!row) throw new UserError(messages.trash.notFound);
    return row.id;
  }
  const [row] = await db
    .insert(s.paymentProfiles)
    .values({ ownerId, name: v.name, instructions: v.instructions })
    .returning({ id: s.paymentProfiles.id });
  return row!.id;
}

export async function setPaymentProfileActive(ownerId: string, id: string, active: boolean) {
  await db
    .update(s.paymentProfiles)
    .set({ active })
    .where(and(live(s.paymentProfiles, ownerId), eq(s.paymentProfiles.id, id)));
}

/* ------------------------------------------------------------------ */
/* Business details (invoice header)                                   */
/* ------------------------------------------------------------------ */

export type BusinessSettings = {
  businessName: string;
  businessEmail: string;
  businessWebsite: string;
  businessAddress: string;
  logoUrl: string;
  taxId: string;
  invoicePrefix: string;
  invoiceDueDays: number;
  workHoursPerDay: number;
  invoiceFooter: string;
  defaultPaymentProfileId: string;
  reportingCurrency: string;
};

export async function getBusiness(ownerId: string): Promise<BusinessSettings> {
  const [r] = await db.select().from(s.settings).where(eq(s.settings.ownerId, ownerId));
  return {
    businessName: r?.businessName ?? "PixGads",
    businessEmail: r?.businessEmail ?? "",
    businessWebsite: r?.businessWebsite ?? "",
    businessAddress: r?.businessAddress ?? "",
    logoUrl: r?.logoUrl ?? "",
    taxId: r?.taxId ?? "",
    invoicePrefix: r?.invoicePrefix ?? "PIX",
    invoiceDueDays: r?.invoiceDueDays ?? 14,
    workHoursPerDay: (r?.workMinutesPerDay ?? 360) / 60,
    invoiceFooter: r?.invoiceFooter ?? "",
    defaultPaymentProfileId: r?.defaultPaymentProfileId ?? "",
    reportingCurrency: r?.reportingCurrency ?? "USD",
  };
}

export async function saveBusiness(ownerId: string, v: z.output<typeof businessInput>) {
  if (v.defaultPaymentProfileId) {
    const [p] = await db
      .select({ id: s.paymentProfiles.id })
      .from(s.paymentProfiles)
      .where(
        and(live(s.paymentProfiles, ownerId), eq(s.paymentProfiles.id, v.defaultPaymentProfileId)),
      );
    if (!p) throw new UserError(messages.trash.notFound);
  }
  const values = {
    businessName: v.businessName,
    businessEmail: v.businessEmail || null,
    businessWebsite: v.businessWebsite ? normalizeUrl(v.businessWebsite) : null,
    businessAddress: v.businessAddress || null,
    logoUrl: v.logoUrl ? normalizeUrl(v.logoUrl) : null,
    taxId: v.taxId || null,
    invoicePrefix: v.invoicePrefix,
    invoiceDueDays: v.invoiceDueDays,
    workMinutesPerDay: Math.round(v.workHoursPerDay * 60),
    invoiceFooter: v.invoiceFooter || null,
    defaultPaymentProfileId: v.defaultPaymentProfileId || null,
  };
  await db
    .insert(s.settings)
    .values({ ownerId, ...values })
    .onConflictDoUpdate({ target: s.settings.ownerId, set: values });
}

function isUniqueViolation(err: unknown): boolean {
  const code =
    (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  return code === "23505";
}
