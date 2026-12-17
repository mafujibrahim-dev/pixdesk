const escapeLike = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);

/** `%text%` for ILIKE, with the user's own % and _ taken literally. */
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

/** `text%` for ILIKE: matches that start with the query rank first. */
export function prefixPattern(q: string): string {
  return `${escapeLike(q)}%`;
}
