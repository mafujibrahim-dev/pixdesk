import "server-only";
import { and, asc, desc, eq, isNotNull, isNull, lt, ne, or } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { isAllowedEmail } from "@/lib/auth/allowlist";
import { DEVICE_COOKIE, DEVICE_DAYS, readDevice, signDevice } from "@/lib/auth/device-cookie";
import { checkPassword } from "@/lib/auth/password";
import {
  expiresFor,
  newSessionToken,
  PENDING_MINUTES,
  readSession,
  SESSION_COOKIE,
  SESSION_DAYS,
  sessionKey,
  signSession,
  tokenHash,
  type SessionStage,
} from "@/lib/auth/session-cookie";
import { matchCode, newTotpSecret, otpauthUrl } from "@/lib/auth/totp";
import { publicEnv } from "@/lib/env";
import { serverEnv } from "@/lib/server-env";
import { todayKey } from "@/lib/time";
import { decrypt, encrypt } from "@/lib/vault-crypto";
import { db, matched, schema as s } from "./core";
import { vaultKeys } from "./keys";
import { clearLimits, hitLimits, type Limit } from "./limits";

/*
 * Sign-in without Supabase: password (bcrypt), then a code from an authenticator app (TOTP),
 * then a session (a random token in a signed cookie; the database keeps only its hash).
 * The pure parts live in src/lib/auth and are unit-tested.
 */

const f = s.authFactors;
const se = s.sessions;
const u = s.users;

/** Wrong codes allowed in one sign-in before it has to start again from the password. */
export const MAX_FAILED_CODES = 5;
/** last_seen_at is written at most this often. */
const SEEN_EVERY_MS = 10 * 60_000;
const DAY_MS = 86_400_000;

export const factorAad = (factorId: string) => `${factorId}:totp`;

function key() {
  if (!serverEnv.VAULT_KEY) throw new Error("VAULT_KEY is required to sign in");
  return sessionKey(serverEnv.VAULT_KEY);
}

/** Secure cookies on https (the live site); plain http on localhost. */
export const secureCookies = () => publicEnv.NEXT_PUBLIC_APP_URL.startsWith("https://");

async function setCookie(token: string, stage: SessionStage) {
  const expires = expiresFor(stage);
  const value = await signSession({ token, stage, expires }, await key());
  (await cookies()).set(SESSION_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookies(),
    path: "/",
    expires: new Date(expires),
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

async function userAgent() {
  return (await headers()).get("user-agent")?.slice(0, 255) ?? null;
}

/** The user for an email and password, or null. bcrypt runs either way (no timing hints). */
export async function checkCredentials(email: string, password: string) {
  const allowed = isAllowedEmail(email, serverEnv.ALLOWED_EMAIL);
  const [user] = allowed
    ? await db.select().from(u).where(eq(u.email, email.trim().toLowerCase()))
    : [];
  const ok = await checkPassword(password, user?.passwordHash);
  return ok && user ? user : null;
}

/** Your authenticators that are set up, oldest first. */
export function verifiedFactors(ownerId: string) {
  return db
    .select({ id: f.id, name: f.name, createdAt: f.createdAt, lastUsedAt: f.lastUsedAt })
    .from(f)
    .where(and(eq(f.ownerId, ownerId), isNotNull(f.verifiedAt)))
    .orderBy(asc(f.createdAt));
}

/** Expired devices and abandoned half-finished sign-ins go away. */
async function pruneSessions(ownerId: string) {
  const now = Date.now();
  await db
    .delete(se)
    .where(
      and(
        eq(se.ownerId, ownerId),
        or(
          lt(se.lastSeenAt, new Date(now - SESSION_DAYS * DAY_MS)),
          and(ne(se.stage, "ok"), lt(se.createdAt, new Date(now - PENDING_MINUTES * 60_000))),
        ),
      ),
    );
}

/** After a correct password: a half-finished session (code next, or authenticator setup). */
export async function startSignIn(ownerId: string): Promise<SessionStage> {
  await pruneSessions(ownerId);
  const stage: SessionStage = (await verifiedFactors(ownerId)).length ? "mfa" : "setup-2fa";
  const token = newSessionToken();
  // Times from this process's clock, so they compare with Date.now() above.
  const now = new Date();
  await db.insert(se).values({
    ownerId,
    tokenHash: await tokenHash(token),
    stage,
    userAgent: await userAgent(),
    createdAt: now,
    lastSeenAt: now,
  });
  await setCookie(token, stage);
  return stage;
}

export type CurrentSession = {
  session: typeof se.$inferSelect;
  user: typeof u.$inferSelect;
};

/** The session behind this request's cookie, at any stage, or null. */
export async function currentSession(): Promise<CurrentSession | null> {
  const read = await readSession((await cookies()).get(SESSION_COOKIE)?.value, await key());
  if (!read) return null;
  const [row] = await db
    .select({ session: se, user: u })
    .from(se)
    .innerJoin(u, eq(u.id, se.ownerId))
    .where(eq(se.tokenHash, await tokenHash(read.token)));
  if (!row || row.session.stage !== read.stage) return null;
  if (!isAllowedEmail(row.user.email, serverEnv.ALLOWED_EMAIL)) return null;
  const now = Date.now();
  const stale =
    row.session.stage === "ok"
      ? row.session.lastSeenAt.getTime() < now - SESSION_DAYS * DAY_MS
      : row.session.createdAt.getTime() < now - PENDING_MINUTES * 60_000;
  return stale ? null : row;
}

/** Marks a session as used: its 30 days count from here. */
export async function touchSession(session: CurrentSession["session"]) {
  if (Date.now() - session.lastSeenAt.getTime() < SEEN_EVERY_MS) return;
  await db.update(se).set({ lastSeenAt: new Date() }).where(eq(se.id, session.id));
}

type FactorRow = { id: string; secretCipher: string; lastUsedStep: number | null };

/** Checks a code against one authenticator and uses it up: each code works once. */
async function spendCode(factor: FactorRow, code: string): Promise<boolean> {
  let secret: string;
  try {
    secret = decrypt(factor.secretCipher, vaultKeys(), factorAad(factor.id));
  } catch {
    return false;
  }
  const step = matchCode(secret, code, { lastUsedStep: factor.lastUsedStep });
  if (step === null) return false;
  // Compare-and-set, so the same code sent twice at once can't win twice.
  const res = await db
    .update(f)
    .set({ lastUsedStep: step, lastUsedAt: new Date() })
    .where(and(eq(f.id, factor.id), or(isNull(f.lastUsedStep), lt(f.lastUsedStep, step))));
  return matched(res) === 1;
}

export type CodeResult = "ok" | "wrong" | "locked" | "gone" | { waitSec: number };

async function wrongCode(cur: CurrentSession): Promise<"wrong" | "locked"> {
  const failed = cur.session.failedCodes + 1;
  if (failed >= MAX_FAILED_CODES) {
    await db.delete(se).where(eq(se.id, cur.session.id));
    await clearSessionCookie();
    return "locked";
  }
  await db.update(se).set({ failedCodes: failed }).where(eq(se.id, cur.session.id));
  return "wrong";
}

/** A finished sign-in gets a new token, so the half-finished one is worthless. */
async function finish(cur: CurrentSession, factorId: string) {
  const token = newSessionToken();
  const res = await db
    .update(se)
    .set({
      tokenHash: await tokenHash(token),
      stage: "ok",
      factorId,
      failedCodes: 0,
      lastSeenAt: new Date(),
    })
    .where(and(eq(se.id, cur.session.id), eq(se.stage, cur.session.stage)));
  if (matched(res) !== 1) throw new Error("The sign-in changed meanwhile");
  await setCookie(token, "ok");
  (await cookies()).set(
    DEVICE_COOKIE,
    await signDevice((await knownDevice()) ?? crypto.randomUUID(), await key()),
    {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookies(),
      path: "/",
      maxAge: DEVICE_DAYS * 86_400,
    },
  );
}

/** The id of a browser that has finished a sign-in before, or null. */
export async function knownDevice(): Promise<string | null> {
  return readDevice((await cookies()).get(DEVICE_COOKIE)?.value, await key());
}

/** The code step of a sign-in. */
export async function finishSignIn(factorId: string, code: string): Promise<CodeResult> {
  const cur = await currentSession();
  if (!cur || cur.session.stage !== "mfa") return "gone";
  const [factor] = await db
    .select()
    .from(f)
    .where(and(eq(f.id, factorId), eq(f.ownerId, cur.user.id), isNotNull(f.verifiedAt)));
  // Counted across sign-ins: whoever has the password could otherwise start over after every
  // 5 wrong codes and guess on forever.
  const device = await knownDevice();
  const limit: Limit = {
    ...(device ? { kind: "code:device", who: device } : { kind: "code:account", who: cur.user.id }),
    max: 10,
    windowMs: 3_600_000,
  };
  const { allowed, waitSec } = await hitLimits([limit]);
  if (!allowed) return { waitSec };
  if (factor && (await spendCode(factor, code))) {
    await clearLimits([limit]);
    await finish(cur, factor.id);
    return "ok";
  }
  return wrongCode(cur);
}

/** A name nobody else of yours uses: "PixDesk 2026-12-22", then "… (2)". */
async function freeName(ownerId: string, base: string) {
  const taken = new Set(
    (await db.select({ name: f.name }).from(f).where(eq(f.ownerId, ownerId))).map((r) => r.name),
  );
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} (${n})`)) return `${base} (${n})`;
}

export type PendingFactor = { id: string; name: string; secret: string; url: string };

/**
 * The authenticator being set up (one not yet confirmed with a code), made if there's none.
 * Unconfirmed ones older than an hour are dropped.
 */
export async function pendingFactor(ownerId: string, email: string): Promise<PendingFactor> {
  await db
    .delete(f)
    .where(
      and(
        eq(f.ownerId, ownerId),
        isNull(f.verifiedAt),
        lt(f.createdAt, new Date(Date.now() - 3_600_000)),
      ),
    );
  const keys = vaultKeys();
  const [open] = await db
    .select()
    .from(f)
    .where(and(eq(f.ownerId, ownerId), isNull(f.verifiedAt)))
    .orderBy(desc(f.createdAt))
    .limit(1);
  if (open) {
    const secret = decrypt(open.secretCipher, keys, factorAad(open.id));
    return { id: open.id, name: open.name, secret, url: otpauthUrl(secret, email) };
  }
  const id = crypto.randomUUID();
  const secret = newTotpSecret();
  const name = await freeName(ownerId, `PixDesk ${todayKey()}`);
  await db.insert(f).values({
    id,
    ownerId,
    name,
    secretCipher: encrypt(secret, keys[0]!, factorAad(id)),
    createdAt: new Date(),
  });
  return { id, name, secret, url: otpauthUrl(secret, email) };
}

/** Confirms a new authenticator with its first code. */
export async function confirmFactor(ownerId: string, factorId: string, code: string) {
  const [factor] = await db
    .select()
    .from(f)
    .where(and(eq(f.id, factorId), eq(f.ownerId, ownerId), isNull(f.verifiedAt)));
  if (!factor || !(await spendCode(factor, code))) return false;
  await db.update(f).set({ verifiedAt: new Date() }).where(eq(f.id, factor.id));
  return true;
}

/** The setup step of a sign-in (no authenticator yet): confirms one, then signs you in. */
export async function finishSetup(factorId: string, code: string): Promise<CodeResult> {
  const cur = await currentSession();
  if (!cur || cur.session.stage !== "setup-2fa") return "gone";
  if (await confirmFactor(cur.user.id, factorId, code)) {
    await finish(cur, factorId);
    return "ok";
  }
  return wrongCode(cur);
}

/** For the vault unlock: a fresh code from any of your authenticators. */
export async function checkOwnerCode(ownerId: string, code: string): Promise<boolean> {
  const factors = await db
    .select()
    .from(f)
    .where(and(eq(f.ownerId, ownerId), isNotNull(f.verifiedAt)));
  for (const factor of factors) if (await spendCode(factor, code)) return true;
  return false;
}

/** Signs this device out (the session row goes, so the cookie stops working everywhere). */
export async function signOutHere() {
  const read = await readSession((await cookies()).get(SESSION_COOKIE)?.value, await key());
  if (read) await db.delete(se).where(eq(se.tokenHash, await tokenHash(read.token)));
  await clearSessionCookie();
}
