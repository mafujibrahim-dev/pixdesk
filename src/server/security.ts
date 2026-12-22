import "server-only";
import { and, desc, eq, isNotNull, ne } from "drizzle-orm";
import QRCode from "qrcode";
import { deviceLabel } from "@/lib/auth/device";
import {
  checkPassword,
  hashPassword,
  passwordProblem,
  PASSWORD_MIN_LENGTH,
} from "@/lib/auth/password";
import { fill, messages } from "@/lib/i18n";
import { confirmFactor, pendingFactor, verifiedFactors } from "./auth";
import { db, schema as s, UserError } from "./core";

/* Settings → Security: what the Supabase dashboard did before M2. */

const t = messages.security;
const f = s.authFactors;
const se = s.sessions;

export type SecurityFactor = { id: string; name: string; createdAt: Date; lastUsedAt: Date | null };
export type SecurityDevice = {
  id: string;
  device: string;
  signedInAt: Date;
  lastSeenAt: Date;
  current: boolean;
};

export async function securityOverview(ownerId: string, sessionId: string) {
  const [user] = await db
    .select({ passwordChangedAt: s.users.passwordChangedAt })
    .from(s.users)
    .where(eq(s.users.id, ownerId));
  const factors: SecurityFactor[] = await verifiedFactors(ownerId);
  const rows = await db
    .select()
    .from(se)
    .where(and(eq(se.ownerId, ownerId), eq(se.stage, "ok")))
    .orderBy(desc(se.lastSeenAt));
  const devices: SecurityDevice[] = rows.map((r) => ({
    id: r.id,
    device: deviceLabel(r.userAgent),
    signedInAt: r.createdAt,
    lastSeenAt: r.lastSeenAt,
    current: r.id === sessionId,
  }));
  return { passwordChangedAt: user?.passwordChangedAt ?? null, factors, devices };
}

/** A new password ends every other signed-in device; this one stays signed in. */
export async function changePassword(
  ownerId: string,
  sessionId: string,
  v: { current: string; next: string; repeat: string },
) {
  const [user] = await db.select().from(s.users).where(eq(s.users.id, ownerId));
  if (!(await checkPassword(v.current, user?.passwordHash))) throw new UserError(t.wrongPassword);
  const problem = passwordProblem(v.next);
  if (problem === "short") throw new UserError(fill(t.tooShort, { n: PASSWORD_MIN_LENGTH }));
  if (problem === "long") throw new UserError(t.tooLong);
  if (v.next !== v.repeat) throw new UserError(t.mismatch);
  await db.transaction(async (tx) => {
    await tx
      .update(s.users)
      .set({ passwordHash: await hashPassword(v.next), passwordChangedAt: new Date() })
      .where(eq(s.users.id, ownerId));
    await tx.delete(se).where(and(eq(se.ownerId, ownerId), ne(se.id, sessionId)));
  });
}

/** Starts adding an authenticator: the QR code and key for your app to read. */
export async function startAddFactor(ownerId: string, email: string) {
  const p = await pendingFactor(ownerId, email);
  const svg = await QRCode.toString(p.url, { type: "svg", margin: 1 });
  return {
    id: p.id,
    name: p.name,
    secret: p.secret,
    qr: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`,
  };
}

async function nameFree(ownerId: string, name: string, except?: string) {
  const [clash] = await db
    .select({ id: f.id })
    .from(f)
    .where(and(eq(f.ownerId, ownerId), eq(f.name, name), except ? ne(f.id, except) : undefined));
  if (clash) throw new UserError(t.nameTaken);
}

/** Finishes adding one: its first code proves the app has the key. */
export async function confirmAddFactor(
  ownerId: string,
  v: { id: string; name: string; code: string },
) {
  await nameFree(ownerId, v.name, v.id);
  if (!(await confirmFactor(ownerId, v.id, v.code))) throw new UserError(messages.auth.invalidCode);
  await db
    .update(f)
    .set({ name: v.name })
    .where(and(eq(f.id, v.id), eq(f.ownerId, ownerId)));
}

export async function renameFactor(ownerId: string, v: { id: string; name: string }) {
  await nameFree(ownerId, v.name, v.id);
  await db
    .update(f)
    .set({ name: v.name })
    .where(and(eq(f.id, v.id), eq(f.ownerId, ownerId)));
}

/** Removes an authenticator. The last one stays, so you can always sign in. */
export async function removeFactor(ownerId: string, id: string) {
  await db.transaction(async (tx) => {
    const set = await tx
      .select({ id: f.id })
      .from(f)
      .where(and(eq(f.ownerId, ownerId), isNotNull(f.verifiedAt)))
      .for("update");
    if (!set.some((x) => x.id === id)) throw new UserError(messages.trash.notFound);
    if (set.length <= 1) throw new UserError(t.lastFactor);
    await tx.delete(f).where(and(eq(f.id, id), eq(f.ownerId, ownerId)));
  });
}

/** Signs out every device but this one. */
export async function signOutOthers(ownerId: string, sessionId: string) {
  await db.delete(se).where(and(eq(se.ownerId, ownerId), ne(se.id, sessionId)));
}
