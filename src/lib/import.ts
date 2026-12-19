import { STAGES, type Stage } from "@/config/stages";
import { COUNTRIES } from "./countries";
import { CURRENCIES, type Currency } from "./money";

/**
 * CSV import: the fields each kind of import understands, how CSV headers map onto them
 * (PixDesk's own export maps itself), and readers for the values people actually type.
 */
export const IMPORT_KINDS = ["clients", "projects", "payments"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];
export const IMPORT_MAX_ROWS = 5000;

export type ImportField = { key: string; required?: boolean; aliases: string[] };

const CLIENT_REF = ["client", "client_name", "client_id", "customer", "customer_name", "company"];

export const IMPORT_FIELDS: Record<ImportKind, ImportField[]> = {
  clients: [
    {
      key: "name",
      required: true,
      aliases: ["name", "client", "client_name", "full_name", "contact", "contact_name"],
    },
    {
      key: "company",
      aliases: ["company", "company_name", "business", "organization", "organisation"],
    },
    { key: "email", aliases: ["email", "email_address", "e_mail"] },
    { key: "phone", aliases: ["phone", "phone_number", "mobile", "whatsapp", "tel", "telephone"] },
    { key: "country", aliases: ["country", "country_code", "location"] },
    { key: "website", aliases: ["website", "url", "site", "store", "web"] },
    { key: "leadSource", aliases: ["lead_source", "lead_source_id", "source", "channel"] },
    { key: "stage", aliases: ["stage", "status", "pipeline_stage"] },
    { key: "lostReason", aliases: ["lost_reason", "reason"] },
    { key: "expectedValue", aliases: ["expected_value", "deal_value", "value", "budget"] },
    { key: "expectedCurrency", aliases: ["expected_value_currency", "currency"] },
    {
      key: "nextFollowUp",
      aliases: [
        "next_follow_up_at_dhaka",
        "next_follow_up_at",
        "next_follow_up",
        "follow_up",
        "follow_up_date",
      ],
    },
    { key: "tags", aliases: ["tags", "labels"] },
    { key: "notes", aliases: ["notes", "note", "comments", "description"] },
  ],
  projects: [
    { key: "client", required: true, aliases: CLIENT_REF },
    {
      key: "title",
      required: true,
      aliases: ["title", "project", "project_name", "project_title", "name"],
    },
    { key: "serviceType", aliases: ["service_type", "service", "type"] },
    { key: "pricingType", aliases: ["pricing_type", "pricing", "billing"] },
    { key: "value", aliases: ["value", "price", "fixed_price", "budget", "amount"] },
    { key: "currency", aliases: ["currency"] },
    { key: "hourlyRate", aliases: ["hourly_rate", "rate"] },
    { key: "status", aliases: ["status", "status_id", "stage"] },
    { key: "startDate", aliases: ["start_date", "start", "started", "started_on"] },
    { key: "deadline", aliases: ["deadline", "due_date", "due", "end_date"] },
    { key: "paymentDueDate", aliases: ["payment_due_date", "payment_due"] },
    { key: "description", aliases: ["description", "notes", "details"] },
    { key: "sourcePlatform", aliases: ["source_platform", "platform", "marketplace"] },
  ],
  payments: [
    { key: "client", required: true, aliases: CLIENT_REF },
    {
      key: "receivedOn",
      required: true,
      aliases: ["received_on", "date", "paid_on", "payment_date", "received"],
    },
    { key: "gross", required: true, aliases: ["gross", "amount", "gross_amount", "total", "paid"] },
    { key: "currency", aliases: ["currency"] },
    {
      key: "platformFee",
      aliases: ["platform_fee", "fee", "service_fee", "upwork_fee", "fiverr_fee"],
    },
    { key: "withdrawalFee", aliases: ["withdrawal_fee", "transfer_fee", "payout_fee"] },
    { key: "rateToBdt", aliases: ["rate_to_bdt", "exchange_rate", "fx_rate", "bdt_rate"] },
    { key: "method", aliases: ["method", "payment_method", "via"] },
    { key: "invoice", aliases: ["invoice", "invoice_number", "invoice_no", "invoice_id"] },
    { key: "project", aliases: ["project", "project_title", "project_id"] },
    { key: "note", aliases: ["note", "notes", "memo", "description"] },
  ],
};

export function normalizeHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

/** Field key → column index (or null), each column used at most once, earliest alias first. */
export function guessMapping(header: string[], kind: ImportKind): Record<string, number | null> {
  const norm = header.map(normalizeHeader);
  const used = new Set<number>();
  const out: Record<string, number | null> = {};
  for (const field of IMPORT_FIELDS[kind]) {
    out[field.key] = null;
    for (const alias of field.aliases) {
      const i = norm.findIndex((h, n) => h === alias && !used.has(n));
      if (i >= 0) {
        out[field.key] = i;
        used.add(i);
        break;
      }
    }
  }
  return out;
}

/* Value readers */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const isDay = (y: number, m: number, d: number) =>
  m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();

/**
 * A day from what spreadsheets write: 2026-12-19 (with or without a time), 19/12/2026,
 * 19-12-2026, 19.12.2026 (day first, as in Bangladesh and the UK; month first only when the day
 * can't be a month, e.g. 12/31/2026), "19 Dec 2026", "Dec 19, 2026".
 */
export function parseImportDay(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ t].*)?$/.exec(v);
  if (m) return isDay(+m[1]!, +m[2]!, +m[3]!) ? `${m[1]}-${pad(+m[2]!)}-${pad(+m[3]!)}` : null;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:\s.*)?$/.exec(v);
  if (m) {
    let [a, b] = [+m[1]!, +m[2]!];
    const y = m[3]!.length === 2 ? 2000 + +m[3]! : +m[3]!;
    if (b > 12 && a <= 12) [a, b] = [b, a];
    return isDay(y, b, a) ? `${y}-${pad(b)}-${pad(a)}` : null;
  }
  m = /^(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})$/.exec(v) ?? null;
  if (m) {
    const month = MONTHS.indexOf(m[2]!) + 1;
    return month && isDay(+m[3]!, month, +m[1]!) ? `${m[3]}-${pad(month)}-${pad(+m[1]!)}` : null;
  }
  m = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(v);
  if (m) {
    const month = MONTHS.indexOf(m[1]!) + 1;
    return month && isDay(+m[3]!, month, +m[2]!) ? `${m[3]}-${pad(month)}-${pad(+m[2]!)}` : null;
  }
  return null;
}

const SYMBOLS: Record<string, Currency> = {
  $: "USD",
  "£": "GBP",
  "€": "EUR",
  "৳": "BDT",
  tk: "BDT",
};

export function parseCurrency(raw: string): Currency | null {
  const v = raw.trim().toUpperCase();
  if ((CURRENCIES as readonly string[]).includes(v)) return v as Currency;
  return SYMBOLS[raw.trim().toLowerCase()] ?? null;
}

/**
 * An amount as decimal text, and the currency if the cell shows one: "$1,250.50" →
 * { amount: "1250.50", currency: "USD" }; "1.250,50 EUR" → "1250.50" EUR; "৳ 60,000" → BDT.
 */
export function parseImportAmount(
  raw: string,
): { amount: string; currency: Currency | null } | null {
  let v = raw.trim();
  if (!v) return null;
  let currency: Currency | null = null;
  const code = /\b(USD|GBP|EUR|BDT|TK)\b/i.exec(v);
  if (code) {
    currency = parseCurrency(code[1]!);
    v = v.replace(code[0], "");
  }
  const symbol = /[$£€৳]/.exec(v);
  if (symbol) {
    currency ??= SYMBOLS[symbol[0]]!;
    v = v.replace(symbol[0], "");
  }
  v = v.replace(/\s/g, "");
  // European style: 1.250,50
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(v) || /^\d+,\d{1,2}$/.test(v))
    v = v.replace(/\./g, "").replace(",", ".");
  v = v.replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  return { amount: v, currency };
}

const STAGE_WORDS: Record<string, Stage> = {
  new_lead: "new_lead",
  new: "new_lead",
  lead: "new_lead",
  prospect: "new_lead",
  opportunity: "opportunity",
  qualified: "opportunity",
  proposal_sent: "proposal_sent",
  proposal: "proposal_sent",
  quoted: "proposal_sent",
  won: "won",
  client: "won",
  active: "won",
  customer: "won",
  lost: "lost",
  closed_lost: "lost",
};

export function parseStage(raw: string): Stage | null {
  const v = normalizeHeader(raw);
  if (!v) return null;
  if ((STAGES as readonly string[]).includes(v)) return v as Stage;
  return STAGE_WORDS[v] ?? null;
}

export function parsePricing(raw: string): "fixed" | "hourly" | "retainer" | null {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  if (/^(fixed|fixed[_ ]price|project)$/.test(v)) return "fixed";
  if (/^(hourly|hour|per[_ ]hour)$/.test(v)) return "hourly";
  if (/^(retainer|monthly)$/.test(v)) return "retainer";
  return null;
}

/** "GB", "gb", "United Kingdom", "UK" → "GB". */
export function parseCountry(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^[a-z]{2}$/i.test(v)) {
    const code = v.toUpperCase() === "UK" ? "GB" : v.toUpperCase();
    return COUNTRIES.some((c) => c.code === code) ? code : null;
  }
  const lower = v.toLowerCase();
  const alias: Record<string, string> = {
    usa: "US",
    "united states of america": "US",
    america: "US",
    uk: "GB",
    england: "GB",
    "great britain": "GB",
    britain: "GB",
    scotland: "GB",
    wales: "GB",
    holland: "NL",
  };
  if (alias[lower]) return alias[lower]!;
  return COUNTRIES.find((c) => c.name.toLowerCase() === lower)?.code ?? null;
}

/** "seo; shopify, retainer" → "seo, shopify, retainer" (the form's comma list). */
export function tagsText(raw: string): string {
  return raw
    .split(/[;,|]/)
    .map((t) => t.trim())
    .filter(Boolean)
    .join(", ");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const looksLikeId = (v: string) => UUID.test(v.trim());
