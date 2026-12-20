import "server-only";
import { and, desc, eq, gte, isNull } from "drizzle-orm";
import { findDuplicates } from "@/lib/duplicates";
import { fill, messages } from "@/lib/i18n";
import {
  IMPORT_FIELDS,
  IMPORT_MAX_ROWS,
  looksLikeId,
  parseCountry,
  parseCurrency,
  parseImportAmount,
  parseImportDay,
  parsePricing,
  parseStage,
  tagsText,
  type ImportKind,
} from "@/lib/import";
import { parseToMinor, type Currency } from "@/lib/money";
import { parsePhone } from "@/lib/phone";
import { clientInput, type ClientInput } from "@/lib/validation/client";
import { paymentInput, type PaymentInput } from "@/lib/validation/money";
import { projectInput, type ProjectInput } from "@/lib/validation/project";
import type { z } from "zod";
import { clientValues } from "./clients";
import { db, live, logActivity, schema as s, UserError, matched } from "./core";
import { reportingCurrency } from "./fx";
import { refreshForPayments } from "./money-status";
import { defaultFees, platformProfile } from "./payment-defaults";
import { paymentValues } from "./payments";
import { listFeeProfiles } from "./money-settings";
import { projectValues } from "./projects";
import { softDelete } from "./trash";
import { minorToInput } from "@/lib/money";

const t = messages.importer;

/** A CSV row after column mapping: field key → the cell's text. */
export type ImportRow = Record<string, string>;
export type RowCheck = {
  row: number;
  status: "ok" | "warning" | "error";
  duplicate: boolean;
  label: string;
  messages: string[];
};

type Checked<I> = RowCheck & { input?: I; note?: string };

/* ------------------------------------------------------------------ */
/* What's already there                                                */
/* ------------------------------------------------------------------ */

async function existing(ownerId: string) {
  const [clients, sources, statuses, projects, invoices, payments, fees] = await Promise.all([
    db
      .select({
        id: s.clients.id,
        name: s.clients.name,
        company: s.clients.company,
        email: s.clients.email,
        phone: s.clients.phone,
        leadSource: s.leadSources.name,
      })
      .from(s.clients)
      .leftJoin(s.leadSources, eq(s.leadSources.id, s.clients.leadSourceId))
      .where(live(s.clients, ownerId)),
    db
      .select({ id: s.leadSources.id, name: s.leadSources.name })
      .from(s.leadSources)
      .where(live(s.leadSources, ownerId)),
    db
      .select({
        id: s.projectStatuses.id,
        name: s.projectStatuses.name,
        closed: s.projectStatuses.isClosed,
      })
      .from(s.projectStatuses)
      .where(live(s.projectStatuses, ownerId))
      .orderBy(s.projectStatuses.sortOrder),
    db
      .select({
        id: s.projects.id,
        title: s.projects.title,
        clientId: s.projects.clientId,
        sourcePlatform: s.projects.sourcePlatform,
      })
      .from(s.projects)
      .where(live(s.projects, ownerId)),
    db
      .select({
        id: s.invoices.id,
        number: s.invoices.number,
        clientId: s.invoices.clientId,
        currency: s.invoices.currency,
      })
      .from(s.invoices)
      .where(live(s.invoices, ownerId)),
    db
      .select({
        clientId: s.payments.clientId,
        receivedOn: s.payments.receivedOn,
        gross: s.payments.grossMinor,
        currency: s.payments.currency,
      })
      .from(s.payments)
      .where(live(s.payments, ownerId)),
    listFeeProfiles(ownerId),
  ]);
  return { clients, sources, statuses, projects, invoices, payments, fees };
}
type Existing = Awaited<ReturnType<typeof existing>>;

const lower = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

function findClient(x: Existing, raw: string) {
  const v = raw.trim();
  if (!v) return { error: t.clientMissing };
  if (looksLikeId(v)) {
    const c = x.clients.find((c) => c.id === v.toLowerCase());
    return c ? { client: c } : { error: fill(t.clientUnknown, { name: v }) };
  }
  const byName = x.clients.filter((c) => lower(c.name) === lower(v));
  const matches = byName.length ? byName : x.clients.filter((c) => lower(c.company) === lower(v));
  if (matches.length === 1) return { client: matches[0]! };
  return { error: fill(matches.length ? t.clientAmbiguous : t.clientUnknown, { name: v }) };
}

/** Form-schema errors as readable lines ("Email: Enter a valid email"). */
function issues(kind: ImportKind, error: z.ZodError) {
  const labels = t.fields[kind] as Record<string, string>;
  return error.issues.map((i) => {
    const key = String(i.path[0] ?? "");
    return `${labels[key] ?? key}: ${i.message}`;
  });
}

/* ------------------------------------------------------------------ */
/* Checking rows                                                       */
/* ------------------------------------------------------------------ */

function checkClients(x: Existing, rows: ImportRow[]): Checked<z.output<typeof clientInput>>[] {
  const seen: {
    id: string;
    name: string;
    company: string | null;
    email: string | null;
    phone: string | null;
  }[] = x.clients.map((c) => ({ ...c }));
  return rows.map((r, n) => {
    const msgs: string[] = [];
    let status: RowCheck["status"] = "ok";
    const extras: string[] = [];
    const country = r.country ? parseCountry(r.country) : null;
    if (r.country && !country) {
      msgs.push(fill(t.countryUnknown, { value: r.country }));
      extras.push(`Country: ${r.country}`);
    }
    let leadSourceId = "";
    if (r.leadSource) {
      const src = x.sources.find(
        (s) => s.id === r.leadSource!.trim() || lower(s.name) === lower(r.leadSource),
      );
      if (src) leadSourceId = src.id;
      else msgs.push(fill(t.sourceUnknown, { value: r.leadSource }));
    }
    const stage = r.stage ? parseStage(r.stage) : "new_lead";
    if (r.stage && !stage) msgs.push(fill(t.stageUnknown, { value: r.stage }));
    const expected = r.expectedValue ? parseImportAmount(r.expectedValue) : null;
    if (r.expectedValue && !expected) msgs.push(fill(t.amountBad, { value: r.expectedValue }));
    const followUp = r.nextFollowUp ? parseImportDay(r.nextFollowUp) : null;
    if (r.nextFollowUp && !followUp) msgs.push(fill(t.dateBad, { value: r.nextFollowUp }));

    const input: ClientInput = {
      name: (r.name ?? "").trim().slice(0, 120),
      company: (r.company ?? "").slice(0, 160),
      website: r.website ?? "",
      email: (r.email ?? "").toLowerCase(),
      phone: r.phone ?? "",
      country: country ?? "",
      leadSourceId,
      stage: stage ?? "new_lead",
      lostReason: stage === "lost" ? r.lostReason || t.importedReason : "",
      expectedValue: expected?.amount ?? "",
      expectedCurrency: expected?.currency ?? parseCurrency(r.expectedCurrency ?? "") ?? "USD",
      nextFollowUpAt: followUp ? `${followUp}T10:00` : "",
      tags: tagsText(r.tags ?? ""),
      confirmDuplicates: true,
    };
    // A bad email, phone or website is dropped (kept in the first note), not the whole client.
    let parsed = clientInput.safeParse(input);
    if (!parsed.success) {
      for (const key of ["email", "phone", "website"] as const) {
        if (parsed.error.issues.some((i) => i.path[0] === key) && input[key]) {
          msgs.push(fill(t.dropped, { field: t.fields.clients[key], value: input[key]! }));
          extras.push(`${t.fields.clients[key]}: ${input[key]}`);
          input[key] = "";
        }
      }
      parsed = clientInput.safeParse(input);
    }
    const label = input.name || `#${n + 2}`;
    if (!parsed.success)
      return {
        row: n,
        status: "error",
        duplicate: false,
        label,
        messages: issues("clients", parsed.error),
      };
    if (msgs.length) status = "warning";

    const phone = input.phone ? parsePhone(input.phone, input.country) : null;
    const dupes = findDuplicates(
      {
        name: input.name,
        email: input.email || null,
        phone: phone?.e164 ?? null,
        company: input.company || null,
      },
      seen,
    );
    if (dupes.length) {
      msgs.unshift(
        fill(t.duplicateClient, { name: dupes[0]!.name, why: dupes[0]!.reasons.join(", ") }),
      );
      status = "warning";
    }
    seen.push({
      id: `row-${n}`,
      name: input.name,
      company: input.company || null,
      email: input.email || null,
      phone: phone?.e164 ?? null,
    });
    const note = [r.notes?.trim(), ...extras].filter(Boolean).join("\n") || undefined;
    return {
      row: n,
      status,
      duplicate: dupes.length > 0,
      label,
      messages: msgs,
      input: parsed.data,
      note,
    };
  });
}

function checkProjects(x: Existing, rows: ImportRow[]): Checked<z.output<typeof projectInput>>[] {
  const firstOpen = x.statuses.find((st) => !st.closed)?.id ?? "";
  const seen = x.projects.map((p) => `${p.clientId}:${lower(p.title)}`);
  return rows.map((r, n) => {
    const label = r.title?.trim() || `#${n + 2}`;
    const found = findClient(x, r.client ?? "");
    if ("error" in found)
      return { row: n, status: "error", duplicate: false, label, messages: [found.error!] };
    const msgs: string[] = [];
    const value = r.value ? parseImportAmount(r.value) : null;
    const rate = r.hourlyRate ? parseImportAmount(r.hourlyRate) : null;
    if (r.value && !value) msgs.push(fill(t.amountBad, { value: r.value }));
    if (r.hourlyRate && !rate) msgs.push(fill(t.amountBad, { value: r.hourlyRate }));
    const currency = parseCurrency(r.currency ?? "") ?? value?.currency ?? rate?.currency ?? "USD";
    const pricing = r.pricingType ? parsePricing(r.pricingType) : null;
    if (r.pricingType && !pricing) msgs.push(fill(t.pricingUnknown, { value: r.pricingType }));
    let statusId = firstOpen;
    if (r.status) {
      const st = x.statuses.find(
        (st) => st.id === r.status!.trim() || lower(st.name) === lower(r.status),
      );
      if (st) statusId = st.id;
      else msgs.push(fill(t.statusUnknown, { value: r.status }));
    }
    const day = (raw: string | undefined, field: string) => {
      if (!raw) return "";
      const d = parseImportDay(raw);
      if (!d) msgs.push(fill(t.dateBadField, { field, value: raw }));
      return d ?? "";
    };
    const labels = t.fields.projects;
    const input: ProjectInput = {
      clientId: found.client.id,
      title: (r.title ?? "").trim().slice(0, 160),
      serviceType: (r.serviceType ?? "").slice(0, 80),
      pricingType: pricing ?? (rate && !value ? "hourly" : "fixed"),
      value: value?.amount ?? "",
      hourlyRate: rate?.amount ?? "",
      currency,
      statusId,
      startDate: day(r.startDate, labels.startDate),
      deadline: day(r.deadline, labels.deadline),
      paymentDueDate: day(r.paymentDueDate, labels.paymentDueDate),
      description: (r.description ?? "").slice(0, 4000),
      sourcePlatform: (r.sourcePlatform ?? "").slice(0, 60),
    };
    const parsed = projectInput.safeParse(input);
    if (!parsed.success)
      return {
        row: n,
        status: "error",
        duplicate: false,
        label,
        messages: issues("projects", parsed.error),
      };
    const key = `${found.client.id}:${lower(input.title)}`;
    const duplicate = seen.includes(key);
    if (duplicate) msgs.unshift(fill(t.duplicateProject, { client: found.client.name }));
    seen.push(key);
    return {
      row: n,
      status: msgs.length ? "warning" : "ok",
      duplicate,
      label: `${input.title} · ${found.client.name}`,
      messages: msgs,
      input: parsed.data,
    };
  });
}

type PaymentCheck = Checked<z.output<typeof paymentInput>> & { feesFromProfiles?: boolean };

function checkPayments(x: Existing, rows: ImportRow[]): PaymentCheck[] {
  const seen = x.payments.map((p) => `${p.clientId}:${p.receivedOn}:${p.currency}:${p.gross}`);
  const withdrawal = x.fees.find((f) => f.kind === "withdrawal" && f.active);
  return rows.map((r, n) => {
    const found = findClient(x, r.client ?? "");
    const fallback = `#${n + 2}`;
    if ("error" in found)
      return {
        row: n,
        status: "error",
        duplicate: false,
        label: fallback,
        messages: [found.error!],
      };
    const client = found.client;
    const msgs: string[] = [];
    const errors: string[] = [];
    const day = parseImportDay(r.receivedOn ?? "");
    if (!day)
      errors.push(
        fill(t.dateBadField, { field: t.fields.payments.receivedOn, value: r.receivedOn ?? "" }),
      );
    const gross = parseImportAmount(r.gross ?? "");
    if (!gross) errors.push(fill(t.amountBad, { value: r.gross ?? "" }));

    let invoice: Existing["invoices"][number] | undefined;
    if (r.invoice) {
      invoice = x.invoices.find(
        (i) =>
          i.clientId === client.id &&
          (i.id === r.invoice!.trim() || lower(i.number) === lower(r.invoice)),
      );
      if (!invoice) msgs.push(fill(t.invoiceUnknown, { value: r.invoice }));
    }
    let project: Existing["projects"][number] | undefined;
    if (r.project) {
      project = x.projects.find(
        (p) =>
          p.clientId === client.id &&
          (p.id === r.project!.trim() || lower(p.title) === lower(r.project)),
      );
      if (!project) msgs.push(fill(t.projectUnknown, { value: r.project }));
    }
    const currency =
      parseCurrency(r.currency ?? "") ??
      gross?.currency ??
      (invoice?.currency as Currency | undefined) ??
      null;
    if (!currency) errors.push(t.currencyMissing);
    const label = `${client.name} · ${r.gross ?? ""}${day ? ` · ${day}` : ""}`;
    if (errors.length)
      return { row: n, status: "error", duplicate: false, label, messages: errors };

    const amount = (raw: string | undefined) =>
      raw ? (parseImportAmount(raw)?.amount ?? null) : null;
    const platformFee = amount(r.platformFee);
    const withdrawalFee = amount(r.withdrawalFee);
    if (r.platformFee && platformFee === null)
      msgs.push(fill(t.amountBad, { value: r.platformFee }));
    if (r.withdrawalFee && withdrawalFee === null)
      msgs.push(fill(t.amountBad, { value: r.withdrawalFee }));
    const rate = r.rateToBdt ? (parseImportAmount(r.rateToBdt)?.amount ?? null) : null;
    const platform = platformProfile(
      x.fees,
      project?.sourcePlatform ?? null,
      client.leadSource ?? null,
    );
    const feesFromProfiles = platformFee === null && withdrawalFee === null;

    let fees = { platformFee: platformFee ?? "", withdrawalFee: withdrawalFee ?? "" };
    if (feesFromProfiles) {
      try {
        const f = defaultFees(parseToMinor(gross!.amount, currency!), platform, withdrawal);
        fees = {
          platformFee: minorToInput(f.platformFee, currency!),
          withdrawalFee: minorToInput(f.withdrawalFee, currency!),
        };
      } catch {
        // the schema below reports the bad amount
      }
    }
    const input: PaymentInput = {
      clientId: client.id,
      projectId: project?.id ?? "",
      invoiceId: invoice?.id ?? "",
      receivedOn: day!,
      currency: currency!,
      gross: gross!.amount,
      platformFeeId: feesFromProfiles ? (platform?.id ?? "") : "",
      withdrawalFeeId: feesFromProfiles ? (withdrawal?.id ?? "") : "",
      ...fees,
      rateToBdt: rate ?? "",
      rateManual: rate !== null,
      method: (r.method ?? (feesFromProfiles ? withdrawal?.name : "") ?? "").slice(0, 60),
      note: (r.note ?? "").slice(0, 1000),
    };
    const parsed = paymentInput.safeParse(input);
    if (!parsed.success)
      return {
        row: n,
        status: "error",
        duplicate: false,
        label,
        messages: issues("payments", parsed.error),
      };
    if (invoice && invoice.currency !== currency)
      return {
        row: n,
        status: "error",
        duplicate: false,
        label,
        messages: [fill(t.invoiceCurrency, { currency: invoice.currency })],
      };
    const key = `${client.id}:${day}:${currency}:${parseToMinor(gross!.amount, currency!)}`;
    const duplicate = seen.includes(key);
    if (duplicate) msgs.unshift(t.duplicatePayment);
    seen.push(key);
    // Information, not a warning: which fee profiles worked out the fees.
    const info =
      feesFromProfiles && (platform || withdrawal)
        ? [
            fill(t.feesFromProfiles, {
              profiles: [platform?.name, withdrawal?.name].filter(Boolean).join(" + "),
            }),
          ]
        : [];
    return {
      row: n,
      status: msgs.length ? "warning" : "ok",
      duplicate,
      label,
      messages: [...msgs, ...info],
      input: parsed.data,
      feesFromProfiles,
    };
  });
}

function checkAll(kind: ImportKind, x: Existing, rows: ImportRow[]) {
  if (rows.length > IMPORT_MAX_ROWS) throw new UserError(fill(t.tooMany, { max: IMPORT_MAX_ROWS }));
  const known = new Set(IMPORT_FIELDS[kind].map((f) => f.key));
  const clean = rows.map((r) =>
    Object.fromEntries(
      Object.entries(r)
        .filter(([k, v]) => known.has(k) && typeof v === "string" && v.trim())
        .map(([k, v]) => [k, v.trim().slice(0, 4000)]),
    ),
  );
  if (kind === "clients") return checkClients(x, clean);
  if (kind === "projects") return checkProjects(x, clean);
  return checkPayments(x, clean);
}

const strip = (c: Checked<unknown>): RowCheck => ({
  row: c.row,
  status: c.status,
  duplicate: c.duplicate,
  label: c.label,
  messages: c.messages,
});

export async function previewImport(ownerId: string, kind: ImportKind, rows: ImportRow[]) {
  const checks = checkAll(kind, await existing(ownerId), rows);
  return checks.map(strip);
}

/* ------------------------------------------------------------------ */
/* Importing and undoing                                               */
/* ------------------------------------------------------------------ */

const CHUNK = 500;

export async function runImport(
  ownerId: string,
  v: { kind: ImportKind; fileName: string; rows: ImportRow[]; includeDuplicates: boolean },
) {
  const checks = checkAll(v.kind, await existing(ownerId), v.rows);
  const chosen = checks.filter(
    (c) => c.status !== "error" && c.input && (!c.duplicate || v.includeDuplicates),
  );
  if (!chosen.length) throw new UserError(t.nothingToImport);
  const skipped = checks.length - chosen.length;

  // Payments need the day's exchange rates: fetched (and cached) before the transaction.
  const reporting = v.kind === "payments" ? await reportingCurrency(ownerId) : undefined;
  const payments =
    v.kind === "payments"
      ? await Promise.all(
          (chosen as PaymentCheck[]).map((c) => paymentValues(ownerId, c.input!, reporting)),
        )
      : [];

  const label = v.fileName.slice(0, 120) || "CSV";
  return db.transaction(async (tx) => {
    const [batch] = await tx
      .insert(s.importBatches)
      .values({ ownerId, kind: v.kind, fileName: label, imported: chosen.length, skipped })
      .$returningId();
    const importBatchId = batch!.id;

    if (v.kind === "clients") {
      const rows = (chosen as Checked<z.output<typeof clientInput>>[]).map((c) => ({
        ownerId,
        importBatchId,
        ...clientValues(c.input!),
      }));
      const ids: string[] = [];
      for (let i = 0; i < rows.length; i += CHUNK) {
        const out = await tx
          .insert(s.clients)
          .values(rows.slice(i, i + CHUNK))
          .$returningId();
        ids.push(...out.map((o) => o.id));
      }
      const notes = (chosen as Checked<unknown>[])
        .map((c, i) =>
          c.note ? { ownerId, clientId: ids[i]!, body: c.note.slice(0, 4000) } : null,
        )
        .filter((x): x is { ownerId: string; clientId: string; body: string } => x !== null);
      for (let i = 0; i < notes.length; i += CHUNK)
        await tx.insert(s.clientNotes).values(notes.slice(i, i + CHUNK));
    } else if (v.kind === "projects") {
      const rows = (chosen as Checked<z.output<typeof projectInput>>[]).map((c) => ({
        ownerId,
        importBatchId,
        ...projectValues(c.input!),
      }));
      for (let i = 0; i < rows.length; i += CHUNK)
        await tx.insert(s.projects).values(rows.slice(i, i + CHUNK));
    } else {
      const rows = payments.map((p) => ({ ownerId, importBatchId, ...p.values }));
      for (let i = 0; i < rows.length; i += CHUNK)
        await tx.insert(s.payments).values(rows.slice(i, i + CHUNK));
      await refreshForPayments(tx, ownerId, rows);
    }

    await logActivity(tx, ownerId, {
      entityType: "import",
      entityId: importBatchId,
      action: "created",
      summary: fill(t.activityImported, { n: chosen.length, kind: t.kinds[v.kind], file: label }),
    });
    return { batchId: importBatchId, imported: chosen.length, skipped };
  });
}

export type ImportBatchItem = {
  id: string;
  kind: ImportKind;
  fileName: string;
  imported: number;
  skipped: number;
  createdAt: Date;
  undoneAt: Date | null;
};

/** Imports of the last 30 days (they can be undone). */
export async function listImports(ownerId: string): Promise<ImportBatchItem[]> {
  const rows = await db
    .select()
    .from(s.importBatches)
    .where(
      and(
        live(s.importBatches, ownerId),
        gte(s.importBatches.createdAt, new Date(Date.now() - 30 * 86_400_000)),
      ),
    )
    .orderBy(desc(s.importBatches.createdAt));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as ImportKind,
    fileName: r.fileName,
    imported: r.imported,
    skipped: r.skipped,
    createdAt: r.createdAt,
    undoneAt: r.undoneAt,
  }));
}

/** Moves every row the import made (and still there) to Trash, the usual way. */
export async function undoImport(ownerId: string, id: string) {
  const open = and(
    live(s.importBatches, ownerId),
    eq(s.importBatches.id, id),
    isNull(s.importBatches.undoneAt),
  );
  const [batch] = await db.select().from(s.importBatches).where(open);
  // Claimed by compare-and-set, so two clicks never undo twice.
  if (
    !batch ||
    matched(await db.update(s.importBatches).set({ undoneAt: new Date() }).where(open)) !== 1
  )
    throw new UserError(messages.trash.notFound);
  const table =
    batch.kind === "clients" ? s.clients : batch.kind === "projects" ? s.projects : s.payments;
  const type =
    batch.kind === "clients" ? "client" : batch.kind === "projects" ? "project" : "payment";
  const rows = await db
    .select({ id: table.id })
    .from(table)
    .where(and(live(table, ownerId), eq(table.importBatchId, id)));
  for (const r of rows) await softDelete(ownerId, type, r.id);
  await logActivity(db, ownerId, {
    entityType: "import",
    entityId: id,
    action: "undone",
    summary: fill(t.activityUndone, { n: rows.length, file: batch.fileName }),
  });
  return { removed: rows.length };
}
