const escapeLike = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);

/** `%text%` for LIKE, with the user's own % and _ taken literally. */
export function likePattern(q: string): string {
  return `%${escapeLike(q)}%`;
}

/** A short piece of `body` around the first match, for note results. */
export function snippet(body: string, q: string, width = 70): string {
  const flat = body.replace(/\s+/g, " ").trim();
  const at = flat.toLowerCase().indexOf(q.toLowerCase());
  if (at < 0 || flat.length <= width) return flat.slice(0, width);
  const start = Math.max(0, at - Math.floor((width - q.length) / 2));
  const piece = flat.slice(start, start + width);
  return `${start > 0 ? "…" : ""}${piece}${start + width < flat.length ? "…" : ""}`;
}

/** `text%` for LIKE: matches that start with the query rank first. */
export function prefixPattern(q: string): string {
  return `${escapeLike(q)}%`;
}

function trigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (!word) continue;
    const padded = `  ${word} `;
    for (let i = 0; i + 3 <= padded.length; i++) out.add(padded.slice(i, i + 3));
  }
  return out;
}

/**
 * How alike two strings are, 0 to 1, the way Postgres pg_trgm measures it: shared
 * three-letter pieces of each word over all pieces ("olivia benet" vs "olivia bennett" = 0.647).
 */
export function trigramSimilarity(a: string, b: string): number {
  const x = trigrams(a);
  const y = trigrams(b);
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const t of x) if (y.has(t)) shared++;
  return shared / (x.size + y.size - shared);
}
