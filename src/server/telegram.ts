import "server-only";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gte, isNull, lt, notInArray, sql } from "drizzle-orm";
import { followUpsDue, splitMyDay } from "@/lib/day";
import { findDuplicates } from "@/lib/duplicates";
import { publicEnv } from "@/lib/env";
import { formatDate, formatTime, toLocalInput } from "@/lib/format";
import { parseRate, settle } from "@/lib/fx";
import { fill, messages } from "@/lib/i18n";
import { formatMoney, minorToInput, parseToMinor, type Currency } from "@/lib/money";
import { parsePhone } from "@/lib/phone";
import { serverEnv } from "@/lib/server-env";
import {
  alertKindOf,
  BOT_COMMANDS,
  buildDigest,
  digestDue,
  escapeHtml,
  isQuietHour,
  parseCommand,
  parseLeadCommand,
  parsePaid,
  splitDue,
  type DigestData,
} from "@/lib/telegram";
import { formatClock, weekdayOf } from "@/lib/timekeeping";
import { localDayBounds, todayKey, APP_TZ } from "@/lib/time";
import { parseApiInstant } from "@/lib/api-format";
import { trigramSimilarity } from "@/lib/search-text";
import { clientInput } from "@/lib/validation/client";
import { paymentInput } from "@/lib/validation/money";
import { taskInput } from "@/lib/validation/project";
import { listClients, saveClient } from "./clients";
import { withSource } from "./context";
import {
  db,
  kickWebhooks,
  live,
  schema as s,
  UserError,
  matched,
  keepExisting,
  insertOnce,
} from "./core";
import { getRate, reportingCurrency } from "./fx";
import { listInvoices } from "./invoices";
import { upcomingDeadlines } from "./notifications";
import { defaultFees, paymentDefaults } from "./payment-defaults";
import { savePayment } from "./payments";
import { myDayTasks, saveTask, setTaskStatus } from "./tasks";
import { runningTimer } from "./time";

const t = messages.telegram;
const st = s.settings;
const SOURCE = "Telegram";
const appUrl = () => publicEnv.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");

/* ------------------------------------------------------------------ */
/* Bot API                                                             */
/* ------------------------------------------------------------------ */

export function telegramMode(): "polling" | "webhook" | "off" {
  if (!serverEnv.TELEGRAM_BOT_TOKEN) return "off";
  return serverEnv.TELEGRAM_MODE ?? (process.env.NODE_ENV === "production" ? "webhook" : "polling");
}
export const telegramReady = () => telegramMode() !== "off";

class TelegramError extends Error {
  constructor(
    readonly code: number,
    description: string,
  ) {
    super(`Telegram ${code}: ${description}`);
  }
}

/** Calls the Bot API. Errors never include the token. */
async function tg<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
  const token = serverEnv.TELEGRAM_BOT_TOKEN;
  if (!token) throw new UserError(t.notConfigured);
  const wait = typeof params.timeout === "number" ? params.timeout * 1000 : 0;
  let res: Response;
  try {
    const base = serverEnv.TELEGRAM_API_URL ?? "https://api.telegram.org";
    res = await fetch(`${base}/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(wait + 15_000),
    });
  } catch (err) {
    throw new TelegramError(
      0,
      (err as Error).name === "TimeoutError" ? "timed out" : "network error",
    );
  }
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    result?: T;
    error_code?: number;
    description?: string;
  };
  if (!body.ok)
    throw new TelegramError(body.error_code ?? res.status, body.description ?? "failed");
  return body.result as T;
}

/** Sends a file (sendDocument; Telegram takes up to 50 MB from bots). */
export async function sendFile(chatId: string, name: string, bytes: Uint8Array, caption: string) {
  const token = serverEnv.TELEGRAM_BOT_TOKEN;
  if (!token) throw new UserError(t.notConfigured);
  const form = new FormData();
  form.set("chat_id", chatId);
  form.set("caption", caption);
  form.set("parse_mode", "HTML");
  form.set(
    "document",
    new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" }),
    name,
  );
  const base = serverEnv.TELEGRAM_API_URL ?? "https://api.telegram.org";
  let res: Response;
  try {
    res = await fetch(`${base}/bot${token}/sendDocument`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
  } catch (err) {
    throw new TelegramError(
      0,
      (err as Error).name === "TimeoutError" ? "timed out" : "network error",
    );
  }
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error_code?: number;
    description?: string;
  };
  if (!body.ok)
    throw new TelegramError(body.error_code ?? res.status, body.description ?? "failed");
}

type Button = { text: string; url?: string; callback_data?: string };

async function send(chatId: string, html: string, buttons: Button[][] = []) {
  return tg<{ message_id: number }>("sendMessage", {
    chat_id: chatId,
    text: html,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...(buttons.length ? { reply_markup: { inline_keyboard: buttons } } : {}),
  });
}

async function edit(chatId: string, messageId: number, html: string, buttons: Button[][] = []) {
  await tg("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text: html,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: buttons },
  }).catch(() => {});
}

const open = (path: string, text: string = t.open): Button => ({ text, url: `${appUrl()}${path}` });

let botName: string | null = null;
export async function botUsername(): Promise<string | null> {
  if (botName || !telegramReady()) return botName;
  botName = (await tg<{ username: string }>("getMe").catch(() => null))?.username ?? null;
  return botName;
}

/* ------------------------------------------------------------------ */
/* Linking your chat                                                   */
/* ------------------------------------------------------------------ */

const hash = (code: string) => createHash("sha256").update(code.toUpperCase()).digest("hex");
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export async function telegramStatus(ownerId: string) {
  const [row] = await db
    .select({
      chatId: st.telegramChatId,
      digestTime: st.digestTime,
      digestDays: st.digestDays,
      digestWhenOverdue: st.digestWhenOverdue,
      alerts: st.telegramAlerts,
      quiet: st.telegramQuiet,
      digestSentOn: st.digestSentOn,
      offsiteSentOn: st.offsiteSentOn,
    })
    .from(st)
    .where(eq(st.ownerId, ownerId));
  return {
    mode: telegramMode(),
    bot: await botUsername(),
    linked: Boolean(row?.chatId),
    digestTime: row?.digestTime ?? "09:00",
    digestDays: row?.digestDays ?? [0, 1, 2, 3, 4],
    digestWhenOverdue: row?.digestWhenOverdue ?? true,
    alerts: row?.alerts ?? [],
    quiet: row?.quiet ?? true,
    digestSentOn: row?.digestSentOn ?? null,
    offsiteSentOn: row?.offsiteSentOn ?? null,
  };
}

/** A one-time code to send as /start <code> (10 minutes). */
export async function startLinking(ownerId: string) {
  if (!telegramReady()) throw new UserError(t.notConfigured);
  const code = Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join("");
  await db
    .update(st)
    .set({ telegramLinkHash: hash(code), telegramLinkExpires: new Date(Date.now() + 10 * 60_000) })
    .where(eq(st.ownerId, ownerId));
  const bot = await botUsername();
  return { code, bot, link: bot ? `https://t.me/${bot}?start=${code}` : null };
}

export async function unlink(ownerId: string) {
  await db
    .update(st)
    .set({ telegramChatId: null, telegramLinkHash: null })
    .where(eq(st.ownerId, ownerId));
}

export async function saveTelegramSettings(
  ownerId: string,
  v: {
    digestTime: string;
    digestDays: number[];
    digestWhenOverdue: boolean;
    alerts: string[];
    quiet: boolean;
  },
) {
  await db
    .update(st)
    .set({
      digestTime: v.digestTime,
      digestDays: v.digestDays,
      digestWhenOverdue: v.digestWhenOverdue,
      telegramAlerts: v.alerts,
      telegramQuiet: v.quiet,
    })
    .where(eq(st.ownerId, ownerId));
}

async function chatOf(ownerId: string) {
  const [row] = await db
    .select({ chatId: st.telegramChatId })
    .from(st)
    .where(eq(st.ownerId, ownerId));
  return row?.chatId ?? null;
}

export async function sendTestMessage(ownerId: string) {
  const chat = await chatOf(ownerId);
  if (!chat) throw new UserError(t.notLinked);
  await send(chat, t.testMessage).catch(() => {
    throw new UserError(t.sendFailed);
  });
}

/* ------------------------------------------------------------------ */
/* Incoming updates                                                    */
/* ------------------------------------------------------------------ */

type Update = {
  update_id: number;
  message?: { message_id: number; chat: { id: number; type: string }; text?: string };
  callback_query?: {
    id: string;
    data?: string;
    message?: { message_id: number; chat: { id: number } };
  };
};

/** The owner whose linked chat this is, and claims the update so it runs once. */
async function claim(chatId: string, updateId: number) {
  const [row] = await db
    .select({ ownerId: st.ownerId })
    .from(st)
    .where(eq(st.telegramChatId, chatId));
  if (!row) return null;
  const res = await db
    .update(st)
    .set({ telegramUpdateId: updateId })
    .where(
      and(
        eq(st.ownerId, row.ownerId),
        eq(st.telegramChatId, chatId),
        sql`coalesce(${st.telegramUpdateId}, 0) < ${updateId}`,
      ),
    );
  return matched(res) === 1 ? row.ownerId : null;
}

export async function handleUpdate(update: Update) {
  if (update.callback_query) return handleButton(update.update_id, update.callback_query);
  const msg = update.message;
  if (!msg?.text || msg.chat.type !== "private") return;
  const chatId = String(msg.chat.id);
  const command = parseCommand(msg.text);

  if (command?.cmd === "start" && command.args) return linkChat(chatId, command.args);
  const ownerId = await claim(chatId, update.update_id);
  if (!ownerId) {
    // Already handled (a retry), or a stranger.
    const [known] = await db
      .select({ id: st.ownerId })
      .from(st)
      .where(eq(st.telegramChatId, chatId));
    if (!known) await send(chatId, t.privateBot).catch(() => {});
    return;
  }
  try {
    await withSource(SOURCE, () => runCommand(ownerId, chatId, command, msg.text!));
  } catch (err) {
    const text = err instanceof UserError ? err.message : t.failed;
    if (!(err instanceof UserError)) console.error("[telegram]", err);
    await send(chatId, `⚠️ ${escapeHtml(text)}`).catch(() => {});
  }
  kickWebhooks();
}

async function linkChat(chatId: string, code: string) {
  const valid = and(
    eq(st.telegramLinkHash, hash(code.trim())),
    gte(st.telegramLinkExpires, sql`now(3)`),
  );
  const [found] = await db.select({ ownerId: st.ownerId }).from(st).where(valid);
  const linked =
    found &&
    matched(
      await db
        .update(st)
        .set({ telegramChatId: chatId, telegramLinkHash: null, telegramLinkExpires: null })
        .where(and(eq(st.ownerId, found.ownerId), valid)),
    ) === 1;
  const row = linked ? found : null;
  if (!row) {
    const known = await db.select({ id: st.ownerId }).from(st).where(eq(st.telegramChatId, chatId));
    await send(chatId, known.length ? t.alreadyLinked : t.badCode).catch(() => {});
    return;
  }
  // Reminders from before linking aren't replayed.
  const old = await db
    .select({ id: s.notifications.id })
    .from(s.notifications)
    .where(eq(s.notifications.ownerId, row.ownerId));
  if (old.length) {
    await db
      .insert(s.telegramAlerts)
      .values(old.map((n) => ({ ownerId: row.ownerId, notificationId: n.id, held: true })))
      .onDuplicateKeyUpdate(keepExisting);
  }
  await send(chatId, fill(t.linked, { help: helpText() }));
}

function helpText() {
  return BOT_COMMANDS.map((c) => `/${c.command} · ${escapeHtml(c.description)}`).join("\n");
}

async function runCommand(
  ownerId: string,
  chatId: string,
  command: { cmd: string; args: string } | null,
  text: string,
) {
  switch (command?.cmd) {
    case "today":
      return send(chatId, await todayText(ownerId), [[open("/my-day", t.openMyDay)]]);
    case "task":
      return commandTask(ownerId, chatId, command.args);
    case "lead":
      return commandLead(ownerId, chatId, command.args);
    case "paid":
      return commandPaid(ownerId, chatId, command.args);
    case "help":
    case "start":
      return send(chatId, helpText());
    default:
      // Plain text: suggest /task rather than guessing.
      if (!command && text.trim())
        return send(chatId, fill(t.plainText, { text: escapeHtml(text.trim().slice(0, 100)) }));
      return send(chatId, `${t.unknown}\n\n${helpText()}`);
  }
}

/** The client a piece of text mentions (longest name or company that appears as whole words). */
async function clientIn(ownerId: string, text: string) {
  const lower = ` ${text.toLowerCase()} `;
  const clients = await listClients(ownerId);
  let best: (typeof clients)[number] | undefined;
  let bestLength = 0;
  for (const c of clients) {
    for (const label of [c.name, c.company]) {
      const l = label?.trim().toLowerCase();
      if (l && l.length > 2 && l.length > bestLength && lower.includes(` ${l} `)) {
        best = c;
        bestLength = l.length;
      }
    }
  }
  return best;
}

async function commandTask(ownerId: string, chatId: string, args: string) {
  if (!args) return send(chatId, t.taskUsage);
  const today = todayKey();
  const { title, due } = splitDue(args, today);
  const client = await clientIn(ownerId, title);
  // Linked to the client's newest open project, if they have one.
  let projectId = "";
  let projectTitle: string | null = null;
  if (client) {
    const [p] = await db
      .select({ id: s.projects.id, title: s.projects.title })
      .from(s.projects)
      .leftJoin(s.projectStatuses, eq(s.projectStatuses.id, s.projects.statusId))
      .where(
        and(
          live(s.projects, ownerId),
          eq(s.projects.clientId, client.id),
          sql`coalesce(${s.projectStatuses.isClosed}, false) = false`,
        ),
      )
      .orderBy(desc(s.projects.createdAt))
      .limit(1);
    if (p) {
      projectId = p.id;
      projectTitle = p.title;
    }
  }
  const dueAt = parseApiInstant(due ?? today)!;
  const input = taskInput.parse({
    title: title.slice(0, 200),
    projectId,
    dueAt: toLocalInput(dueAt),
    pinToday: !due,
  });
  const id = await saveTask(ownerId, input);
  await send(
    chatId,
    fill(t.taskAdded, {
      title: escapeHtml(input.title),
      due: escapeHtml(formatDate(dueAt)),
      where: projectTitle ? ` · ${escapeHtml(projectTitle)}` : "",
    }),
    [
      [
        { text: t.done, callback_data: `done:${id}` },
        open(projectId ? `/projects/${projectId}` : "/my-day"),
      ],
    ],
  );
}

async function commandLead(ownerId: string, chatId: string, args: string) {
  const v = parseLeadCommand(args);
  if (!v.name) return send(chatId, t.leadUsage);
  const phone = v.phone ? parsePhone(v.phone, "BD") : null;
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
    { name: v.name, email: v.email, phone: phone?.e164 ?? null },
    existing,
  );
  if (dupes.length) {
    const d = dupes[0]!;
    return send(chatId, fill(t.leadDuplicate, { name: escapeHtml(d.name) }), [
      [open(`/clients/${d.id}`)],
    ]);
  }
  const input = clientInput.safeParse({
    name: v.name.slice(0, 120),
    email: v.email ?? "",
    phone: phone?.e164 ?? "",
    stage: "new_lead",
    nextFollowUpAt: toLocalInput(new Date()),
    confirmDuplicates: true,
  });
  if (!input.success) throw new UserError(t.leadInvalid);
  const res = await saveClient(ownerId, input.data);
  if (!res.saved) throw new UserError(t.leadInvalid);
  await send(chatId, fill(t.leadAdded, { name: escapeHtml(v.name) }), [
    [open(`/clients/${res.id}`)],
  ]);
}

type PendingPayment = {
  clientId: string;
  clientName: string;
  invoiceId: string;
  invoiceNumber: string | null;
  currency: Currency;
  gross: string;
  platformFeeId: string;
  withdrawalFeeId: string;
  platformFee: string;
  withdrawalFee: string;
  method: string;
};

/** Clients whose name or company contains the words; else the closest by trigram similarity. */
async function findClients(ownerId: string, query: string) {
  const q = query.toLowerCase();
  const all = await listClients(ownerId);
  const hits = all.filter((c) => [c.name, c.company].some((x) => x?.toLowerCase().includes(q)));
  if (hits.length) return hits;
  // A typo ("Olivia Benet"): the closest names, as pg_trgm used to rank them.
  return all
    .map((c) => ({
      c,
      name: trigramSimilarity(c.name, q),
      best: Math.max(trigramSimilarity(c.name, q), trigramSimilarity(c.company ?? "", q)),
    }))
    .filter((x) => x.best > 0.3)
    .sort((a, b) => b.name - a.name)
    .slice(0, 3)
    .map((x) => x.c);
}

async function commandPaid(ownerId: string, chatId: string, args: string) {
  const v = parsePaid(args);
  if ("error" in v) return send(chatId, t.paidUsage);
  const clients = await findClients(ownerId, v.client);
  if (!clients.length) return send(chatId, fill(t.noClient, { name: escapeHtml(v.client) }));
  if (clients.length > 1) {
    const names = clients
      .slice(0, 5)
      .map((c) => `• ${escapeHtml(c.name)}`)
      .join("\n");
    return send(chatId, fill(t.manyClients, { names }));
  }
  const client = clients[0]!;

  // An open invoice for exactly this amount (in its currency) is the one being paid.
  const openInvoices = (await listInvoices(ownerId, { clientId: client.id })).filter(
    (i) => i.status === "sent" || i.status === "partially_paid",
  );
  const exact = openInvoices.find((i) => {
    if (v.currency && i.currency !== v.currency) return false;
    try {
      return BigInt(i.total) - BigInt(i.paid) === parseToMinor(v.amount, i.currency);
    } catch {
      return false;
    }
  });
  const d = await paymentDefaults(ownerId, { clientId: client.id, invoiceId: exact?.id ?? null });
  const lastProject = (
    await db
      .select({ currency: s.projects.currency })
      .from(s.projects)
      .where(and(live(s.projects, ownerId), eq(s.projects.clientId, client.id)))
      .orderBy(desc(s.projects.createdAt))
      .limit(1)
  )[0]?.currency as Currency | undefined;
  const currency = v.currency ?? exact?.currency ?? d.currency ?? lastProject;
  if (!currency) return send(chatId, fill(t.whichCurrency, { name: escapeHtml(client.name) }));

  let gross: bigint;
  try {
    gross = parseToMinor(v.amount, currency);
  } catch {
    return send(chatId, t.paidUsage);
  }
  const fees = defaultFees(gross, d.platform, d.withdrawal);
  const today = todayKey();
  const reporting = await reportingCurrency(ownerId);
  const bdt = currency === "BDT" ? "1" : (await getRate(ownerId, today, currency, "BDT"))?.rate;
  const rep =
    currency === reporting ? "1" : (await getRate(ownerId, today, currency, reporting))?.rate;
  if (!bdt || !rep) throw new UserError(messages.payments.rateUnavailable);
  const totals = settle({
    gross,
    platformFee: fees.platformFee,
    withdrawalFee: fees.withdrawalFee,
    currency,
    rateToBdt: parseRate(bdt),
    reportingCurrency: reporting,
    rateToReporting: parseRate(rep),
  });

  const payload: PendingPayment = {
    clientId: client.id,
    clientName: client.name,
    invoiceId: exact?.id ?? "",
    invoiceNumber: exact?.number ?? null,
    currency,
    gross: minorToInput(gross, currency),
    platformFeeId: d.platform?.id ?? "",
    withdrawalFeeId: d.withdrawal?.id ?? "",
    platformFee: minorToInput(fees.platformFee, currency),
    withdrawalFee: minorToInput(fees.withdrawalFee, currency),
    method: d.withdrawal?.name ?? "",
  };
  const [pending] = await db
    .insert(s.telegramPending)
    .values({ ownerId, kind: "payment", payload, expiresAt: new Date(Date.now() + 3_600_000) })
    .$returningId();
  const fee = (minor: bigint, name: string | undefined) =>
    minor > 0n ? `\n− ${formatMoney(minor, currency)} ${escapeHtml(name ?? "")}` : "";
  await send(
    chatId,
    fill(t.paidConfirm, {
      gross: formatMoney(gross, currency),
      client: escapeHtml(client.name),
      invoice: exact ? ` · ${escapeHtml(exact.number)}` : "",
      fees: fee(fees.platformFee, d.platform?.name) + fee(fees.withdrawalFee, d.withdrawal?.name),
      net: formatMoney(totals.netBdt, "BDT"),
      rate: currency === "BDT" ? "" : ` (1 ${currency} = ৳${rateText(bdt)})`,
    }),
    [
      [
        { text: t.confirm, callback_data: `pay:${pending!.id}` },
        { text: t.cancel, callback_data: `cancel:${pending!.id}` },
      ],
    ],
  );
}

/** "124.10176362" → "124.10" (display only; the payment stores the full rate). */
function rateText(rate: string) {
  const [whole, frac = ""] = rate.split(".");
  return `${whole}.${(frac + "00").slice(0, 2)}`;
}

async function handleButton(updateId: number, q: NonNullable<Update["callback_query"]>) {
  const chatId = q.message ? String(q.message.chat.id) : null;
  if (!chatId || !q.data) return;
  const ownerId = await claim(chatId, updateId);
  if (!ownerId) return void tg("answerCallbackQuery", { callback_query_id: q.id }).catch(() => {});
  const [kind, id] = q.data.split(":") as [string, string];
  let note = "";
  try {
    await withSource(SOURCE, async () => {
      if (kind === "done") {
        await setTaskStatus(ownerId, id, "done");
        note = t.markedDone;
        if (q.message) await edit(chatId, q.message.message_id, `✅ ${note}`);
        return;
      }
      const waiting = and(
        eq(s.telegramPending.ownerId, ownerId),
        eq(s.telegramPending.id, id),
        isNull(s.telegramPending.doneAt),
        gte(s.telegramPending.expiresAt, sql`now(3)`),
      );
      const [found] = await db.select().from(s.telegramPending).where(waiting);
      // Claimed by compare-and-set: a double tap logs the payment once.
      const p =
        found &&
        matched(await db.update(s.telegramPending).set({ doneAt: new Date() }).where(waiting)) === 1
          ? found
          : null;
      if (!p) {
        note = t.expired;
        return;
      }
      const v = p.payload as PendingPayment;
      if (kind === "cancel") {
        note = t.cancelled;
        if (q.message) await edit(chatId, q.message.message_id, `✖ ${t.cancelled}`);
        return;
      }
      await savePayment(
        ownerId,
        paymentInput.parse({
          clientId: v.clientId,
          invoiceId: v.invoiceId,
          receivedOn: todayKey(),
          currency: v.currency,
          gross: v.gross,
          platformFeeId: v.platformFeeId,
          withdrawalFeeId: v.withdrawalFeeId,
          platformFee: v.platformFee,
          withdrawalFee: v.withdrawalFee,
          method: v.method,
          note: t.paymentNote,
        }),
      );
      note = t.paymentLogged;
      if (q.message) {
        await edit(
          chatId,
          q.message.message_id,
          fill(t.paidDone, {
            gross: formatMoney(parseToMinor(v.gross, v.currency), v.currency),
            client: escapeHtml(v.clientName),
            invoice: v.invoiceNumber ? ` · ${escapeHtml(v.invoiceNumber)}` : "",
          }),
          [[open("/payments")]],
        );
      }
    });
  } catch (err) {
    note = err instanceof UserError ? err.message : t.failed;
    if (!(err instanceof UserError)) console.error("[telegram]", err);
  }
  await tg("answerCallbackQuery", { callback_query_id: q.id, text: note.slice(0, 190) }).catch(
    () => {},
  );
  kickWebhooks();
}

/* ------------------------------------------------------------------ */
/* Today, the digest and alerts                                        */
/* ------------------------------------------------------------------ */

async function todayText(ownerId: string) {
  return buildDigest(await digestData(ownerId, new Date(), true));
}

async function digestData(ownerId: string, now: Date, onlyToday = false): Promise<DigestData> {
  const today = todayKey(now);
  const [tasks, clients, invoices, deadlines, timer] = await Promise.all([
    myDayTasks(ownerId, now),
    listClients(ownerId),
    onlyToday ? Promise.resolve([]) : listInvoices(ownerId),
    onlyToday ? Promise.resolve([]) : upcomingDeadlines(ownerId, today),
    onlyToday ? Promise.resolve(null) : runningTimer(ownerId),
  ]);
  const day = splitMyDay(tasks, now);
  const { start } = localDayBounds(now);
  const unpaid = invoices.filter(
    (i) =>
      (i.status === "sent" || i.status === "partially_paid") && BigInt(i.total) > BigInt(i.paid),
  );
  const dueBdt = unpaid.reduce(
    (sum, i) =>
      sum + (BigInt(i.totalBdt) * (BigInt(i.total) - BigInt(i.paid))) / (BigInt(i.total) || 1n),
    0n,
  );
  const daysLate = (d: string) =>
    Math.max(1, Math.round((Date.parse(today) - Date.parse(d)) / 86_400_000));
  return {
    heading: onlyToday ? t.todayHeading : t.digestHeading,
    dateLabel: formatDate(now),
    today: [...day.today, ...day.pinned].map((x) => ({
      title: x.title,
      client: x.clientName,
      important: x.priority === "high" || x.priority === "urgent",
      time: x.dueAt ? formatTime(x.dueAt) : null,
    })),
    overdue: day.overdue.map((x) => ({
      title: x.title,
      client: x.clientName,
      days: x.dueAt
        ? Math.max(1, Math.ceil((start.getTime() - x.dueAt.getTime()) / 86_400_000))
        : 1,
    })),
    followUps: followUpsDue(clients, now).map((c) => ({ name: c.name, company: c.company })),
    deadlines: deadlines
      .filter((d) => d.deadline >= today)
      .sort((a, b) => a.deadline.localeCompare(b.deadline))
      .map((d) => ({ title: d.title, client: d.client, dayLabel: formatDate(d.deadline) })),
    money: {
      openCount: unpaid.length,
      dueLabel: unpaid.length ? formatMoney(dueBdt, "BDT") : null,
      overdue: unpaid
        .filter((i) => i.dueDate < today)
        .map((i) => ({
          number: i.number,
          client: i.clientName,
          amount: formatMoney(BigInt(i.total) - BigInt(i.paid), i.currency),
          days: daysLate(i.dueDate),
        })),
    },
    timer: timer
      ? {
          label: timer.taskTitle ?? timer.projectTitle ?? timer.note ?? messages.tasks.personal,
          elapsed: formatClock(Math.floor((now.getTime() - Date.parse(timer.startedAt)) / 1000)),
        }
      : null,
    appUrl: appUrl(),
  };
}

function dhakaMinutes(now: Date) {
  const [h, m] = new Intl.DateTimeFormat("en-GB", {
    timeZone: APP_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(now)
    .split(":")
    .map(Number);
  return h! * 60 + m!;
}

/** Sends today's digest once, at its time (claimed by compare-and-set on digest_sent_on). */
export async function maybeSendDigest(ownerId: string, now = new Date(), force = false) {
  const [row] = await db
    .select({
      chatId: st.telegramChatId,
      time: st.digestTime,
      days: st.digestDays,
      whenOverdue: st.digestWhenOverdue,
      sentOn: st.digestSentOn,
    })
    .from(st)
    .where(eq(st.ownerId, ownerId));
  if (!row?.chatId || !telegramReady()) return false;
  const today = todayKey(now);
  const [hh, mm] = row.time.split(":").map(Number);
  // Cheap checks first: this runs every minute.
  if (!force && (row.sentOn === today || dhakaMinutes(now) < hh! * 60 + mm!)) return false;
  const data = await digestData(ownerId, now);
  const due =
    force ||
    digestDue({
      minutes: dhakaMinutes(now),
      digestMinutes: hh! * 60 + mm!,
      weekday: weekdayOf(today),
      days: row.days,
      alsoWhenOverdue: row.whenOverdue,
      hasOverdue: data.overdue.length > 0 || data.money.overdue.length > 0,
      sentToday: row.sentOn === today,
    });
  if (!due) return false;
  const claimed = await db
    .update(st)
    .set({ digestSentOn: today })
    .where(
      and(eq(st.ownerId, ownerId), force ? sql`true` : sql`not (${st.digestSentOn} <=> ${today})`),
    );
  if (matched(claimed) !== 1) return false;
  try {
    await send(row.chatId, buildDigest(data), [[open("/my-day", t.openMyDay)]]);
    return true;
  } catch (err) {
    // Give the next tick a chance.
    if (!force)
      await db.update(st).set({ digestSentOn: row.sentOn }).where(eq(st.ownerId, ownerId));
    throw err;
  }
}

/** Bell reminders of the kinds you chose, each sent once; held 22:00–08:00 for the digest. */
export async function sendAlerts(ownerId: string, now = new Date()) {
  const [row] = await db
    .select({ chatId: st.telegramChatId, kinds: st.telegramAlerts, quiet: st.telegramQuiet })
    .from(st)
    .where(eq(st.ownerId, ownerId));
  if (!row?.chatId || !telegramReady()) return;
  const n = s.notifications;
  const sent = db
    .select({ id: s.telegramAlerts.notificationId })
    .from(s.telegramAlerts)
    .where(eq(s.telegramAlerts.ownerId, ownerId));
  const fresh = await db
    .select({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      link: n.link,
      entityType: n.entityType,
      entityId: n.entityId,
      priority: s.tasks.priority,
      taskStatus: s.tasks.status,
    })
    .from(n)
    .leftJoin(s.tasks, and(eq(n.entityType, "task"), eq(s.tasks.id, n.entityId)))
    .where(
      and(
        eq(n.ownerId, ownerId),
        isNull(n.deletedAt),
        isNull(n.readAt),
        gte(n.createdAt, new Date(now.getTime() - 86_400_000)),
        notInArray(n.id, sent),
      ),
    )
    .limit(20);
  const hold = row.quiet && isQuietHour(dhakaMinutes(now));
  for (const x of fresh) {
    const kind = alertKindOf(x.type, x.priority === "high" || x.priority === "urgent");
    const wanted = kind && row.kinds.includes(kind) && x.taskStatus !== "done";
    // Claim first, so two servers never send the same alert.
    const claimed = { id: crypto.randomUUID() };
    const won = await insertOnce(
      db
        .insert(s.telegramAlerts)
        .values({ id: claimed.id, ownerId, notificationId: x.id, held: !wanted || hold }),
    );
    if (!won || !wanted || hold) continue;
    try {
      const buttons: Button[] = [];
      if (x.entityType === "task" && x.entityId)
        buttons.push({ text: t.done, callback_data: `done:${x.entityId}` });
      if (x.link) buttons.push(open(x.link));
      const msg = await send(
        row.chatId,
        `🔔 <b>${escapeHtml(x.title)}</b>${x.body ? `\n${escapeHtml(x.body)}` : ""}`,
        buttons.length ? [buttons] : [],
      );
      await db
        .update(s.telegramAlerts)
        .set({ messageId: msg.message_id })
        .where(eq(s.telegramAlerts.id, claimed.id));
    } catch (err) {
      await db.delete(s.telegramAlerts).where(eq(s.telegramAlerts.id, claimed.id));
      console.error("[telegram] alert", (err as Error).message);
      return;
    }
  }
}

/** Old send records and expired buttons. */
export async function pruneTelegram() {
  await db
    .delete(s.telegramPending)
    .where(lt(s.telegramPending.expiresAt, sql`now(3) - interval 1 day`));
  await db
    .delete(s.telegramAlerts)
    .where(lt(s.telegramAlerts.createdAt, sql`now(3) - interval 30 day`));
}

/* ------------------------------------------------------------------ */
/* Receiving: webhook (production) or polling (your PC)                */
/* ------------------------------------------------------------------ */

/** POST /api/telegram: Telegram's webhook, checked with its secret-token header. */
export async function handleTelegram(req: Request): Promise<Response> {
  const secret = serverEnv.TELEGRAM_WEBHOOK_SECRET;
  if (telegramMode() !== "webhook" || !secret) return new Response("Not found", { status: 404 });
  const given = Buffer.from(req.headers.get("x-telegram-bot-api-secret-token") ?? "");
  const want = Buffer.from(secret);
  if (given.length !== want.length || !timingSafeEqual(given, want))
    return new Response("Unauthorized", { status: 401 });
  const update = (await req.json().catch(() => null)) as Update | null;
  if (update?.update_id) {
    await handleUpdate(update).catch((err) => console.error("[telegram]", err));
  }
  return new Response("ok");
}

type Globals = typeof globalThis & { __pixdeskTelegram?: boolean };

/** Starts the bot when the server starts: sets commands, then the webhook or the polling loop. */
export async function startTelegram() {
  const g = globalThis as Globals;
  const mode = telegramMode();
  if (mode === "off" || g.__pixdeskTelegram) return;
  g.__pixdeskTelegram = true;
  try {
    await tg("setMyCommands", { commands: BOT_COMMANDS });
    const info = await tg<{ url: string }>("getWebhookInfo");
    if (mode === "webhook") {
      const url = `${appUrl()}/api/telegram`;
      if (info.url !== url) {
        await tg("setWebhook", {
          url,
          secret_token: serverEnv.TELEGRAM_WEBHOOK_SECRET,
          allowed_updates: ["message", "callback_query"],
        });
      }
      return;
    }
    // Polling (development). Never take over a bot the live server receives through a webhook.
    if (info.url) {
      console.warn("[telegram] the bot has a webhook (the live server): not polling here");
      return;
    }
    void poll();
  } catch (err) {
    console.error("[telegram] start", (err as Error).message);
    g.__pixdeskTelegram = false;
  }
}

async function poll() {
  let offset = 0;
  for (;;) {
    try {
      const updates = await tg<Update[]>("getUpdates", {
        offset,
        timeout: 25,
        allowed_updates: ["message", "callback_query"],
      });
      for (const u of updates) {
        offset = u.update_id + 1;
        await handleUpdate(u).catch((err) => console.error("[telegram]", err));
      }
    } catch (err) {
      const conflict = err instanceof TelegramError && err.code === 409;
      if (conflict)
        console.warn("[telegram] another server is receiving updates; retrying in 5 min");
      await new Promise((r) => setTimeout(r, conflict ? 300_000 : 10_000));
    }
  }
}
