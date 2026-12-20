/** Pure helpers for the .env scripts (kept separate so they can be unit-tested). */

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
