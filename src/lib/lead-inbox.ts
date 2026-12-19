/**
 * Reads what a website form, Calendly or n8n posts to a lead link into one shape. Pure: the
 * server decides whether it's a new lead or a note on an existing client.
 */
export type ParsedLead = {
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  website: string | null;
  /** ISO 3166 alpha-2, when given as such. */
  country: string | null;
  message: string | null;
  /** A lead source name to use instead of the link's default. */
  source: string | null;
  /** When to follow up (a Calendly booking: the call's start time). */
  followUpAt: Date | null;
  /** Everything else that was sent, so nothing is lost (goes into the first note). */
  extras: [string, string][];
  /** The honeypot field was filled in: a bot. */
  spam: boolean;
};

/** Hidden form field that people never fill in and bots do. */
export const HONEYPOT = "_hp";
/** Form field for where to send the visitor after a plain HTML form post. */
export const REDIRECT_FIELD = "_redirect";

const KNOWN: Record<string, keyof ParsedLead | "first" | "last" | "skip"> = {
  name: "name",
  full_name: "name",
  fullname: "name",
  your_name: "name",
  first_name: "first",
  firstname: "first",
  last_name: "last",
  lastname: "last",
  email: "email",
  email_address: "email",
  your_email: "email",
  phone: "phone",
  phone_number: "phone",
  tel: "phone",
  whatsapp: "phone",
  mobile: "phone",
  company: "company",
  company_name: "company",
  business: "company",
  organization: "company",
  website: "website",
  url: "website",
  site: "website",
  country: "country",
  message: "message",
  notes: "message",
  note: "message",
  comments: "message",
  details: "message",
  your_message: "message",
  source: "source",
  lead_source: "source",
  [HONEYPOT]: "skip",
  [REDIRECT_FIELD]: "skip",
};

const text = (v: unknown, max = 2000): string | null => {
  if (v === null || v === undefined) return null;
  const s = (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").trim();
  return s ? s.slice(0, max) : null;
};

const keyOf = (k: string) =>
  k
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

/** Flattens a flat object of form fields (strings, numbers, or arrays of them). */
function flatFields(input: Record<string, unknown>): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(input)) {
    if (Array.isArray(v)) {
      const joined = v
        .map((x) => text(x))
        .filter(Boolean)
        .join(", ");
      if (joined) out.push([k, joined]);
    } else {
      const s = text(v);
      if (s) out.push([k, s]);
    }
  }
  return out;
}

function isCalendly(input: Record<string, unknown>) {
  const payload = input.payload as Record<string, unknown> | undefined;
  return (
    typeof input.event === "string" &&
    input.event.startsWith("invitee.") &&
    !!payload &&
    typeof payload === "object"
  );
}

function fromCalendly(input: Record<string, unknown>): ParsedLead {
  const p = input.payload as Record<string, unknown>;
  const qa = Array.isArray(p.questions_and_answers)
    ? (p.questions_and_answers as { question?: unknown; answer?: unknown }[])
    : [];
  const answer = (re: RegExp) => qa.find((x) => re.test(String(x.question ?? "")))?.answer;
  const event = (p.scheduled_event ?? {}) as Record<string, unknown>;
  const start = text(event.start_time);
  const startAt = start ? new Date(start) : null;
  const extras: [string, string][] = [];
  if (text(event.name)) extras.push(["Booked", text(event.name)!]);
  if (startAt && !Number.isNaN(startAt.getTime())) extras.push(["Call at", startAt.toISOString()]);
  for (const x of qa) {
    const q = text(x.question, 200);
    const a = text(x.answer);
    if (q && a && !/phone|company|website/i.test(q)) extras.push([q, a]);
  }
  return {
    name:
      text(p.name, 120) ?? [text(p.first_name), text(p.last_name)].filter(Boolean).join(" ") ?? "",
    email: text(p.email, 254),
    phone: text(p.text_reminder_number, 40) ?? text(answer(/phone|whatsapp|mobile/i), 40),
    company: text(answer(/company|business|brand/i), 160),
    website: text(answer(/website|url|store/i), 500),
    country: null,
    message: null,
    source: "Calendly",
    followUpAt: startAt && !Number.isNaN(startAt.getTime()) ? startAt : null,
    extras,
    spam: false,
  };
}

export function parseLead(input: unknown): ParsedLead | { error: "empty" | "no_contact" } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "empty" };
  const obj = input as Record<string, unknown>;
  if (isCalendly(obj)) {
    const lead = fromCalendly(obj);
    return lead.name || lead.email ? lead : { error: "no_contact" };
  }

  const lead: ParsedLead = {
    name: "",
    email: null,
    phone: null,
    company: null,
    website: null,
    country: null,
    message: null,
    source: null,
    followUpAt: null,
    extras: [],
    spam: Boolean(text(obj[HONEYPOT])),
  };
  let first = "";
  let last = "";
  for (const [rawKey, value] of flatFields(obj)) {
    const field = KNOWN[keyOf(rawKey)];
    if (field === "skip") continue;
    if (field === "first") first = value.slice(0, 60);
    else if (field === "last") last = value.slice(0, 60);
    else if (field === "name") lead.name ||= value.slice(0, 120);
    else if (field === "email") lead.email ||= value.slice(0, 254);
    else if (field === "phone") lead.phone ||= value.slice(0, 40);
    else if (field === "company") lead.company ||= value.slice(0, 160);
    else if (field === "website") lead.website ||= value.slice(0, 500);
    else if (field === "country")
      lead.country ||= /^[A-Za-z]{2}$/.test(value) ? value.toUpperCase() : null;
    else if (field === "message") lead.message = lead.message ? `${lead.message}\n${value}` : value;
    else if (field === "source") lead.source ||= value.slice(0, 60);
    else lead.extras.push([rawKey.slice(0, 80), value]);
    if (field === "country" && !/^[A-Za-z]{2}$/.test(value)) lead.extras.push(["Country", value]);
  }
  if (!lead.name) lead.name = [first, last].filter(Boolean).join(" ");
  if (!lead.name && lead.email) lead.name = lead.email.split("@")[0]!.slice(0, 120);
  // Someone you can't reach isn't a lead.
  if (!lead.email && !lead.phone) return { error: "no_contact" };
  if (!lead.name) lead.name = lead.phone!;
  return lead;
}

/** The first note on the new client (or the note on an existing one). */
export function leadNote(lead: ParsedLead, via: string): string {
  const lines = [`${via}`];
  if (lead.message) lines.push("", lead.message);
  const details: [string, string | null][] = [
    ["Name", lead.name],
    ["Email", lead.email],
    ["Phone", lead.phone],
    ["Company", lead.company],
    ["Website", lead.website],
  ];
  const extra = [...details.filter((d): d is [string, string] => Boolean(d[1])), ...lead.extras];
  if (extra.length) lines.push("", ...extra.map(([k, v]) => `${k}: ${v}`));
  return lines.join("\n").slice(0, 4000);
}
