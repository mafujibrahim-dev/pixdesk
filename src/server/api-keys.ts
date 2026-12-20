import "server-only";
import { and, desc, eq, isNull, lt, or } from "drizzle-orm";
import { hashApiKey, keyState, newApiKey, normalizeScopes, type KeyState } from "@/lib/api-keys";
import { fill, messages } from "@/lib/i18n";
import { db, logActivity, owned, schema as s, UserError } from "./core";

const k = s.apiKeys;
const t = messages.api;

export type ApiKeyItem = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdAt: Date;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  state: KeyState;
};

export async function listApiKeys(ownerId: string): Promise<ApiKeyItem[]> {
  const rows = await db
    .select({
      id: k.id,
      name: k.name,
      prefix: k.prefix,
      scopes: k.scopes,
      createdAt: k.createdAt,
      expiresAt: k.expiresAt,
      lastUsedAt: k.lastUsedAt,
      revokedAt: k.revokedAt,
    })
    .from(k)
    .where(and(owned(k, ownerId), isNull(k.deletedAt)))
    .orderBy(desc(k.createdAt));
  const now = new Date();
  return rows.map((r) => ({ ...r, state: keyState(r, now) }));
}

/** Creates a key and returns it in full. This is the only time the key is ever available. */
export async function createApiKey(
  ownerId: string,
  v: { name: string; scopes: string[]; expiresInDays: number | null },
) {
  const scopes = normalizeScopes(v.scopes);
  if (!scopes.length) throw new UserError(t.scopesRequired);
  const { key, prefix, hash } = newApiKey();
  const expiresAt = v.expiresInDays ? new Date(Date.now() + v.expiresInDays * 86_400_000) : null;
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(k)
      .values({ ownerId, name: v.name, prefix, hash, scopes, expiresAt })
      .$returningId();
    await logActivity(tx, ownerId, {
      entityType: "api_key",
      entityId: row!.id,
      action: "created",
      after: { scopes },
      summary: fill(t.activityCreated, { name: v.name, prefix }),
    });
    return row!.id;
  });
  return { id, key };
}

export async function revokeApiKey(ownerId: string, id: string) {
  await db.transaction(async (tx) => {
    const where = and(owned(k, ownerId), eq(k.id, id), isNull(k.revokedAt));
    const [row] = await tx
      .select({ name: k.name, prefix: k.prefix })
      .from(k)
      .where(where)
      .for("update");
    if (!row) throw new UserError(messages.trash.notFound);
    await tx.update(k).set({ revokedAt: new Date() }).where(where);
    await logActivity(tx, ownerId, {
      entityType: "api_key",
      entityId: id,
      action: "revoked",
      summary: fill(t.activityRevoked, { name: row.name, prefix: row.prefix }),
    });
  });
}

/** Hides a revoked or expired key from the list (an active key must be revoked first). */
export async function removeApiKey(ownerId: string, id: string) {
  const [row] = await db
    .select({ revokedAt: k.revokedAt, expiresAt: k.expiresAt })
    .from(k)
    .where(and(owned(k, ownerId), eq(k.id, id), isNull(k.deletedAt)));
  if (!row) throw new UserError(messages.trash.notFound);
  if (keyState(row) === "active") throw new UserError(t.revokeFirst);
  await db.update(k).set({ deletedAt: new Date() }).where(eq(k.id, id));
}

export type ApiCaller = { ownerId: string; keyId: string; name: string; scopes: string[] };

/**
 * The caller for a key, or why it can't be used. The lookup is by hash (unique index), so
 * the key itself is never compared or stored.
 */
export async function authenticateApiKey(
  key: string,
): Promise<{ ok: true; caller: ApiCaller } | { ok: false; reason: "invalid" | KeyState }> {
  const [row] = await db
    .select({
      id: k.id,
      ownerId: k.ownerId,
      name: k.name,
      scopes: k.scopes,
      expiresAt: k.expiresAt,
      revokedAt: k.revokedAt,
      deletedAt: k.deletedAt,
      lastUsedAt: k.lastUsedAt,
    })
    .from(k)
    .where(eq(k.hash, hashApiKey(key)));
  if (!row || row.deletedAt) return { ok: false, reason: "invalid" };
  const state = keyState(row);
  if (state !== "active") return { ok: false, reason: state };

  // "Last used", at most once a minute (a busy n8n flow shouldn't write on every call).
  const minuteAgo = new Date(Date.now() - 60_000);
  if (!row.lastUsedAt || row.lastUsedAt < minuteAgo) {
    await db
      .update(k)
      .set({ lastUsedAt: new Date() })
      .where(and(eq(k.id, row.id), or(isNull(k.lastUsedAt), lt(k.lastUsedAt, minuteAgo))));
  }
  return {
    ok: true,
    caller: { ownerId: row.ownerId, keyId: row.id, name: row.name, scopes: row.scopes },
  };
}
