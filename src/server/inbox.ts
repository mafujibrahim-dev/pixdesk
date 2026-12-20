import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, isNull, lt, or } from "drizzle-orm";
import { parseApiInstant } from "@/lib/api-format";
import { addDaysKey } from "@/lib/timekeeping";
import { findDuplicates } from "@/lib/duplicates";
import { publicEnv } from "@/lib/env";
import { toLocalInput } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { buildIcs, type IcsItem } from "@/lib/ics";
import { HONEYPOT, leadNote, parseLead, REDIRECT_FIELD, type ParsedLead } from "@/lib/lead-inbox";
import { parsePhone } from "@/lib/phone";
import { createRateLimiter } from "@/lib/rate-limit";
import { todayKey } from "@/lib/time";
import { clientInput, type ClientInput } from "@/lib/validation/client";
import { calendarEvents } from "./calendar";
import { leadSourceOptions, saveClient } from "./clients";
import { withSource } from "./context";
import { db, kickWebhooks, live, logActivity, schema as s, UserError, keepExisting } from "./core";
import { addNote } from "./related";

const l = s.inboundLinks;
const t = messages.inbox;
type Purpose = "lead" | "calendar";

const TOKEN_PREFIX: Record<Purpose, string> = { lead: "pdl_", calendar: "pdc_" };
const TOKEN = /^pd[lc]_[A-Za-z0-9_-]{32}$/;
const hash = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");
const origin = () => publicEnv.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");

export function linkUrl(purpose: Purpose, token: string) {
  return purpose === "lead"
    ? `${origin()}/api/hooks/lead/${token}`
    : `${origin()}/api/calendar/${token}.ics`;
}

/* ------------------------------------------------------------------ */
/* Managing links                                                      */
/* ------------------------------------------------------------------ */

export type InboundLinkItem = {
  id: string;
  purpose: Purpose;
  name: string;
  prefix: string;
  leadSource: string | null;
  lastUsedAt: Date | null;
  createdAt: Date;
};

export async function listInboundLinks(ownerId: string): Promise<InboundLinkItem[]> {
  const rows = await db
    .select({
      id: l.id,
      purpose: l.purpose,
      name: l.name,
      prefix: l.prefix,
      leadSource: s.leadSources.name,
      lastUsedAt: l.lastUsedAt,
      createdAt: l.createdAt,
    })
    .from(l)
    .leftJoin(s.leadSources, eq(s.leadSources.id, l.leadSourceId))
    .where(live(l, ownerId))
    .orderBy(asc(l.createdAt));
  return rows.map((r) => ({ ...r, purpose: r.purpose as Purpose }));
}

/** Makes a link and returns its full URL, the only time it's available. */
export async function createInboundLink(
  ownerId: string,
  v: { purpose: Purpose; name: string; leadSourceId: string },
) {
  if (v.leadSourceId) {
    const ok = (await leadSourceOptions(ownerId)).some((x) => x.id === v.leadSourceId);
    if (!ok) throw new UserError(messages.trash.notFound);
  }
  const token = TOKEN_PREFIX[v.purpose] + randomBytes(24).toString("base64url");
  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(l)
      .values({
        ownerId,
        purpose: v.purpose,
        name: v.name,
        prefix: token.slice(0, 8),
        tokenHash: hash(token),
        leadSourceId: v.purpose === "lead" ? v.leadSourceId || null : null,
      })
      .$returningId();
    await logActivity(tx, ownerId, {
      entityType: "inbound_link",
      entityId: row!.id,
      action: "created",
      summary: fill(t.activityCreated, { name: v.name }),
    });
  });
  return { url: linkUrl(v.purpose, token) };
}

/** Stops a link at once (and hides it). */
export async function revokeInboundLink(ownerId: string, id: string) {
  await db.transaction(async (tx) => {
    const where = and(live(l, ownerId), eq(l.id, id));
    const [row] = await tx.select({ name: l.name }).from(l).where(where).for("update");
    if (!row) throw new UserError(messages.trash.notFound);
    await tx.update(l).set({ deletedAt: new Date() }).where(where);
    await logActivity(tx, ownerId, {
      entityType: "inbound_link",
      entityId: id,
      action: "revoked",
      summary: fill(t.activityRevoked, { name: row.name }),
    });
  });
}

async function findLink(token: string, purpose: Purpose) {
  if (!TOKEN.test(token) || !token.startsWith(TOKEN_PREFIX[purpose])) return null;
  const [row] = await db
    .select({
      id: l.id,
      ownerId: l.ownerId,
      name: l.name,
      leadSourceId: l.leadSourceId,
      lastUsedAt: l.lastUsedAt,
    })
    .from(l)
    .where(and(eq(l.tokenHash, hash(token)), eq(l.purpose, purpose), isNull(l.deletedAt)));
  return row ?? null;
}

async function touch(id: string) {
  const minuteAgo = new Date(Date.now() - 60_000);
  await db
    .update(l)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(l.id, id), or(isNull(l.lastUsedAt), lt(l.lastUsedAt, minuteAgo))));
}

/* ------------------------------------------------------------------ */
/* Receiving leads                                                     */
/* ------------------------------------------------------------------ */

export type LeadResult = { kind: "created" | "note"; clientId: string };

/** A new client (New lead, follow-up today) or, for someone you know, a note on them. */
export async function receiveLead(
  ownerId: string,
  link: { name: string; leadSourceId: string | null },
  lead: ParsedLead,
): Promise<LeadResult> {
  const phone = lead.phone ? parsePhone(lead.phone, lead.country ?? "") : null;
  const existing = await db
    .select({
      id: s.clients.id,
      name: s.clients.name,
      company: s.clients.company,
      email: s.clients.email,
      phone: s.clients.phone,
    })
    .from(s.clients)
    .where(live(s.clients, ownerId));
  const dupes = findDuplicates(
    { name: lead.name, email: lead.email, phone: phone?.e164 ?? null, company: lead.company },
    existing,
  );
  if (dupes.length) {
    const client = dupes[0]!;
    await addNote(ownerId, client.id, leadNote(lead, fill(t.noteExisting, { via: link.name })));
    await notify(
      ownerId,
      "lead_enquiry",
      fill(t.enquiryTitle, { name: client.name }),
      link.name,
      client.id,
    );
    return { kind: "note", clientId: client.id };
  }

  const sources = await leadSourceOptions(ownerId);
  const named = lead.source
    ? sources.find((x) => x.name.toLowerCase() === lead.source!.toLowerCase())
    : undefined;
  const input: ClientInput = {
    name: lead.name.slice(0, 120),
    company: lead.company ?? "",
    website: lead.website ?? "",
    email: lead.email ?? "",
    phone: phone ? phone.e164 : "",
    phonePick: "",
    country: lead.country ?? "",
    leadSourceId: named?.id ?? link.leadSourceId ?? "",
    stage: "new_lead",
    nextFollowUpAt: toLocalInput(lead.followUpAt ?? new Date()),
    confirmDuplicates: true,
  };
  // A value the form would refuse (an odd website, say) is dropped from the client but kept in the
  // note: name, email, phone, company and website are always written there as sent.
  const inNote = new Set(["name", "email", "phone", "company", "website"]);
  const extras = [...lead.extras];
  let parsed = clientInput.safeParse(input);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof ClientInput | undefined;
      if (key && key !== "name" && typeof input[key] === "string" && input[key]) {
        if (!inNote.has(key)) extras.push([key, String(input[key])]);
        (input as Record<string, unknown>)[key] = "";
      }
    }
    parsed = clientInput.safeParse(input);
    if (!parsed.success) throw new UserError(t.invalid);
  }
  const res = await saveClient(ownerId, parsed.data);
  if (!res.saved) throw new Error("duplicate check was skipped");
  await addNote(
    ownerId,
    res.id,
    leadNote({ ...lead, extras }, fill(t.noteNew, { via: link.name })),
  );
  await notify(ownerId, "new_lead", fill(t.newLeadTitle, { name: input.name }), link.name, res.id);
  return { kind: "created", clientId: res.id };
}

async function notify(ownerId: string, type: string, title: string, via: string, clientId: string) {
  await db
    .insert(s.notifications)
    .values({
      ownerId,
      type,
      title,
      body: fill(t.via, { name: via }),
      link: `/clients/${clientId}`,
      entityType: "client",
      entityId: clientId,
      dedupeKey: `${type}:${clientId}:${Date.now()}`,
    })
    .onDuplicateKeyUpdate(keepExisting);
}

/** 20 posts an hour per link: enough for a busy form, too few to flood you. */
const leadLimiter = createRateLimiter({ limit: 20, windowMs: 3_600_000 });
const MAX_BODY = 10 * 1024;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

async function readFields(req: Request): Promise<{ fields: unknown; form: boolean }> {
  const type = req.headers.get("content-type") ?? "";
  if (Number(req.headers.get("content-length") ?? "0") > MAX_BODY) throw new Error("too_large");
  if (type.includes("multipart/form-data")) {
    const data = await req.formData();
    const out: Record<string, string | string[]> = {};
    for (const [k, v] of data.entries()) {
      if (typeof v !== "string") continue; // files are ignored
      const prev = out[k];
      out[k] = prev === undefined ? v : Array.isArray(prev) ? [...prev, v] : [prev, v];
    }
    return { fields: out, form: true };
  }
  const text = await req.text();
  if (text.length > MAX_BODY) throw new Error("too_large");
  if (type.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(text);
    const out: Record<string, string | string[]> = {};
    for (const k of new Set(params.keys())) {
      const all = params.getAll(k);
      out[k] = all.length > 1 ? all : all[0]!;
    }
    return { fields: out, form: true };
  }
  try {
    return { fields: JSON.parse(text), form: false };
  } catch {
    throw new Error("bad_json");
  }
}

function thanks(fields: unknown, form: boolean): Response {
  if (!form) return Response.json({ ok: true }, { headers: CORS });
  const target = (fields as Record<string, unknown>)[REDIRECT_FIELD];
  if (typeof target === "string" && /^https:\/\/[^\s]+$/i.test(target)) {
    return new Response(null, { status: 303, headers: { Location: target } });
  }
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${t.thanksTitle}</title><body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1>${t.thanksTitle}</h1><p>${t.thanksBody}</p></body>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

/** POST /api/hooks/lead/<token>: a website form, Calendly or n8n sends a lead. */
export async function handleLeadHook(req: Request, token: string): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST")
    return Response.json(
      { error: "Send a POST" },
      { status: 405, headers: { Allow: "POST", ...CORS } },
    );
  const link = await findLink(token, "lead");
  if (!link) return Response.json({ error: "Unknown link" }, { status: 404, headers: CORS });
  const rate = leadLimiter.hit(link.id);
  if (!rate.allowed) {
    return Response.json(
      { error: "Too many leads from this link, try later" },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec), ...CORS } },
    );
  }

  let body: { fields: unknown; form: boolean };
  try {
    body = await readFields(req);
  } catch (err) {
    const tooLarge = (err as Error).message === "too_large";
    return Response.json(
      { error: tooLarge ? "Over 10 KB" : "Send JSON or a form post" },
      { status: tooLarge ? 413 : 400, headers: CORS },
    );
  }
  const lead = parseLead(body.fields);
  if ("error" in lead) {
    return Response.json(
      { error: lead.error === "no_contact" ? "Send at least an email or a phone number" : "Empty" },
      { status: 422, headers: CORS },
    );
  }
  await touch(link.id);
  // A filled-in honeypot is a bot: say thanks, keep nothing.
  if (lead.spam || (body.fields as Record<string, unknown>)[HONEYPOT])
    return thanks(body.fields, body.form);
  const save = () =>
    withSource(fill(t.source, { name: link.name }), () => receiveLead(link.ownerId, link, lead));
  try {
    // One retry for a dropped database connection: a lead from your website must not be lost.
    // A half-saved first try is found by the duplicate check, so the retry adds a note instead.
    await save().catch(async (err) => {
      if (err instanceof UserError) throw err;
      console.warn("[lead inbox] retrying after", (err as Error).message);
      await new Promise((r) => setTimeout(r, 500));
      return save();
    });
  } catch (err) {
    if (err instanceof UserError)
      return Response.json({ error: err.message }, { status: 422, headers: CORS });
    console.error("[lead inbox]", err);
    return Response.json({ error: "Couldn't save the lead" }, { status: 500, headers: CORS });
  }
  kickWebhooks();
  return thanks(body.fields, body.form);
}

/* ------------------------------------------------------------------ */
/* Calendar feed                                                       */
/* ------------------------------------------------------------------ */

/** GET /api/calendar/<token>.ics: deadlines, tasks, follow-ups and money due, for Google Calendar. */
export async function calendarFeed(req: Request, file: string): Promise<Response> {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response(null, { status: 405 });
  const link = await findLink(file.replace(/\.ics$/i, ""), "calendar");
  if (!link) return new Response("Not found", { status: 404 });
  await touch(link.id);
  const today = todayKey();
  const events = await calendarEvents(
    link.ownerId,
    addDaysKey(today, -30),
    addDaysKey(today, 180),
    today,
  );
  const kinds = messages.calendar.kinds as Record<string, string>;
  const items: IcsItem[] = events.map((e) => {
    const at = e.time ? parseApiInstant(`${e.day}T${e.time}`) : null;
    return {
      uid: `${e.kind}-${e.id}-${e.day}@pixdesk`,
      start: at ? { at, minutes: 30 } : { day: e.day },
      summary: `${kinds[e.kind] ?? e.kind}: ${e.title}`,
      description: e.subtitle,
      url: `${origin()}${e.href}`,
    };
  });
  return new Response(req.method === "HEAD" ? null : buildIcs(messages.app.name, items), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="pixdesk.ics"',
      "Cache-Control": "private, max-age=300",
    },
  });
}
