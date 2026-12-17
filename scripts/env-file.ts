/** Pure helpers for scripts/setup-env.ts (kept separate so they can be unit-tested). */

const URL_RE = /^(postgres(?:ql)?:\/\/[^:/@\s]+:)(.*)@([^@/\s]+):(\d+)(\/[^\s]*)$/;

export type DbUrls = { pooled: string; direct: string };

/**
 * Takes a Supabase pooler connection string as copied from the dashboard (with the
 * [YOUR-PASSWORD] placeholder or any password in it), puts the real password in with
 * URL encoding, and returns both pooler URLs:
 * - pooled: transaction pooler, port 6543 (app runtime)
 * - direct: session pooler, port 5432 (migrations)
 */
export function buildDbUrls(copied: string, password: string): DbUrls {
  const input = copied.trim().replace(/^["']|["']$/g, "");
  const match = URL_RE.exec(input);
  if (!match) {
    throw new Error("That doesn't look like a Postgres connection string (postgresql://…).");
  }
  const [, prefix, , host, port, rest] = match as unknown as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];

  if (host.startsWith("db.") && host.endsWith(".supabase.co")) {
    throw new Error(
      "That is the Direct connection string (IPv6 only). Pick Transaction pooler and copy that one.",
    );
  }
  if (port !== "6543" && port !== "5432") {
    throw new Error(`Unexpected port ${port}. Copy the Transaction pooler string (port 6543).`);
  }
  if (!password) throw new Error("The database password is empty.");

  const base = `${prefix}${encodeURIComponent(password)}@${host}`;
  return { pooled: `${base}:6543${rest}`, direct: `${base}:5432${rest}` };
}

/** Sets KEY=value lines in a .env file's text, replacing existing keys and appending new ones. */
export function upsertEnv(content: string, updates: Record<string, string>): string {
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.length ? content.split(/\r?\n/) : [];
  const pending = new Map(Object.entries(updates));

  const out = lines.map((line) => {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    const key = m?.[1];
    if (key && pending.has(key)) {
      const value = pending.get(key)!;
      pending.delete(key);
      return `${key}=${value}`;
    }
    return line;
  });

  if (pending.size) {
    if (out.length && out[out.length - 1] !== "") out.push("");
    for (const [key, value] of pending) out.push(`${key}=${value}`);
    out.push("");
  }
  return out.join(eol);
}
