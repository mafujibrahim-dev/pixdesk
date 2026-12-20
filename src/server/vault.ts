import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { formatTime } from "@/lib/format";
import { fill, messages } from "@/lib/i18n";
import { createRateLimiter } from "@/lib/rate-limit";
import { serverEnv } from "@/lib/server-env";
import { createClient } from "@/lib/supabase/server";
import type { VaultInput, VaultPlatform, vaultInput } from "@/lib/validation/vault";
import {
  aadFor,
  decrypt,
  encrypt,
  parseVaultKey,
  readUnlock,
  signUnlock,
  type VaultKey,
} from "@/lib/vault-crypto";
import type { z } from "zod";
import { db, live, logActivity, schema as s, UserError, type ActionResult, matched } from "./core";

const t = messages.vault;
const UNLOCK_MS = 5 * 60_000;
const COOKIE = "pd_vault";
/** Wrong 2FA codes: 5 tries per 15 minutes, like the login. */
const codeLimiter = createRateLimiter({ limit: 5, windowMs: 15 * 60_000 });

/** Current key first, then the previous one during a rotation. */
export function vaultKeys(): VaultKey[] {
  if (!serverEnv.VAULT_KEY) throw new UserError(t.noKey);
  const keys = [parseVaultKey(serverEnv.VAULT_KEY, serverEnv.VAULT_KEY_VERSION)];
  if (serverEnv.VAULT_KEY_OLD && serverEnv.VAULT_KEY_OLD_VERSION) {
    keys.push(parseVaultKey(serverEnv.VAULT_KEY_OLD, serverEnv.VAULT_KEY_OLD_VERSION));
  }
  return keys;
}

export const vaultReady = () => Boolean(serverEnv.VAULT_KEY);

export type VaultRow = {
  id: string;
  platform: VaultPlatform;
  accountRef: string | null;
  accessLevel: string | null;
  grantedOn: string | null;
  revokedOn: string | null;
  secretLabel: string | null;
  hasSecret: boolean;
  hasNotes: boolean;
};

/** The client's access entries, without any ciphertext. */
export async function listVault(ownerId: string, clientId: string): Promise<VaultRow[]> {
  const v = s.vaultEntries;
  const rows = await db
    .select({
      id: v.id,
      platform: v.platform,
      accountRef: v.accountRef,
      accessLevel: v.accessLevel,
      grantedOn: v.grantedOn,
      revokedOn: v.revokedOn,
      secretLabel: v.secretLabel,
      hasSecret: sql<boolean>`${v.secretCipher} is not null`.mapWith((x) => Number(x) === 1),
      hasNotes: sql<boolean>`${v.notesCipher} is not null`.mapWith((x) => Number(x) === 1),
    })
    .from(v)
    .where(and(live(v, ownerId), eq(v.clientId, clientId)))
    .orderBy(
      sql`${v.revokedOn} is not null`,
      desc(sql`${v.grantedOn} is null`),
      desc(v.grantedOn),
      v.platform,
    );
  return rows.map((r) => ({ ...r, platform: r.platform as VaultPlatform }));
}

const platformName = (p: string) => t.platforms[p as VaultPlatform] ?? p;

export async function saveVault(ownerId: string, v: z.output<typeof vaultInput>) {
  const keys = vaultKeys();
  const [client] = await db
    .select({ name: s.clients.name })
    .from(s.clients)
    .where(and(live(s.clients, ownerId), eq(s.clients.id, v.clientId)));
  if (!client) throw new UserError(messages.errors.generic);

  const id = v.id || crypto.randomUUID();
  const base = {
    platform: v.platform,
    accountRef: v.accountRef || null,
    accessLevel: v.accessLevel || null,
    grantedOn: v.grantedOn || null,
    revokedOn: v.revokedOn || null,
    secretLabel: v.secretLabel || null,
  };
  // Only set a cipher column when there's a new value or a removal; empty keeps it.
  const ciphers: { secretCipher?: string | null; notesCipher?: string | null } = {};
  if (v.secret) ciphers.secretCipher = encrypt(v.secret, keys[0]!, aadFor(id, "secret"));
  else if (v.clearSecret) ciphers.secretCipher = null;
  if (v.notes.trim()) ciphers.notesCipher = encrypt(v.notes, keys[0]!, aadFor(id, "notes"));
  else if (v.clearNotes) ciphers.notesCipher = null;
  const label = `${platformName(v.platform)} (${client.name})`;

  return db.transaction(async (tx) => {
    if (v.id) {
      const res = await tx
        .update(s.vaultEntries)
        .set({ ...base, ...ciphers, updatedAt: new Date() })
        .where(and(live(s.vaultEntries, ownerId), eq(s.vaultEntries.id, v.id)));
      if (!matched(res)) throw new UserError(messages.errors.generic);
      await logActivity(tx, ownerId, {
        entityType: "vault",
        entityId: id,
        action: "updated",
        // Never the secret or notes: only whether they changed.
        summary: `Access: ${label} updated${"secretCipher" in ciphers ? " (secret changed)" : ""}`,
        // Only the client id, so it shows in the client's activity. Never a value.
        after: { clientId: v.clientId },
      });
    } else {
      await tx
        .insert(s.vaultEntries)
        .values({ id, ownerId, clientId: v.clientId, ...base, ...ciphers });
      await logActivity(tx, ownerId, {
        entityType: "vault",
        entityId: id,
        action: "created",
        summary: `Access: → ${label}`,
        after: { clientId: v.clientId },
      });
    }
    return { id };
  });
}

/** When the vault is unlocked for this owner, its expiry (ms); otherwise null. */
export async function unlockedUntil(ownerId: string): Promise<number | null> {
  if (!vaultReady()) return null;
  const jar = await cookies();
  return readUnlock(jar.get(COOKIE)?.value, ownerId, vaultKeys()[0]!);
}

async function verifyTotp(code: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.listFactors();
  for (const f of data?.totp.filter((x) => x.status === "verified") ?? []) {
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: f.id, code });
    if (!error) return true;
  }
  return false;
}

export type RevealResult = { value: string; until: number } | { needsCode: true };

/**
 * Decrypts one secret or notes field. Needs the vault unlocked (a fresh 2FA code within the
 * last 5 minutes); a correct `code` unlocks it. Each reveal is logged, never the value.
 */
export async function reveal(
  ownerId: string,
  v: { id: string; field: "secret" | "notes"; code?: string },
): Promise<ActionResult<RevealResult>> {
  const keys = vaultKeys();
  const jar = await cookies();
  let until = readUnlock(jar.get(COOKIE)?.value, ownerId, keys[0]!);
  if (!until) {
    if (!v.code) return { ok: true, data: { needsCode: true } };
    const hit = codeLimiter.hit(`vault:${ownerId}`);
    if (!hit.allowed) return { ok: false, error: fill(t.tooMany, { s: hit.retryAfterSec }) };
    if (!(await verifyTotp(v.code))) return { ok: false, error: t.badCode };
    codeLimiter.reset(`vault:${ownerId}`);
    until = Date.now() + UNLOCK_MS;
    jar.set(COOKIE, signUnlock(ownerId, until, keys[0]!), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: UNLOCK_MS / 1000,
    });
  }

  const [row] = await db
    .select({
      platform: s.vaultEntries.platform,
      secretLabel: s.vaultEntries.secretLabel,
      secretCipher: s.vaultEntries.secretCipher,
      notesCipher: s.vaultEntries.notesCipher,
      client: s.clients.name,
      clientId: s.vaultEntries.clientId,
    })
    .from(s.vaultEntries)
    .innerJoin(s.clients, eq(s.clients.id, s.vaultEntries.clientId))
    .where(and(live(s.vaultEntries, ownerId), eq(s.vaultEntries.id, v.id)));
  const stored = v.field === "secret" ? row?.secretCipher : row?.notesCipher;
  if (!row || !stored) throw new UserError(messages.errors.generic);
  let value: string;
  try {
    value = decrypt(stored, keys, aadFor(v.id, v.field));
  } catch {
    throw new UserError(t.unreadable);
  }
  const what = v.field === "secret" ? (row.secretLabel ?? t.secretDefault) : "notes";
  await logActivity(db, ownerId, {
    entityType: "vault",
    entityId: v.id,
    action: "revealed",
    summary: `Vault: revealed ${platformName(row.platform)} ${what} for ${row.client}`,
    after: { clientId: row.clientId },
  });
  return { ok: true, data: { value, until } };
}

export async function lockVault() {
  (await cookies()).delete(COOKIE);
}

export const unlockedText = (until: number) =>
  fill(t.unlocked, { time: formatTime(new Date(until)) });
