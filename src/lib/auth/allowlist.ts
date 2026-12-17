/** Normalise an email for comparison: trim and lowercase. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * True only when `email` matches the single allowed email exactly (after normalising).
 * Empty or missing values never match, so a missing env var locks everyone out
 * instead of letting everyone in.
 */
export function isAllowedEmail(
  email: string | null | undefined,
  allowed: string | null | undefined,
): boolean {
  if (!email || !allowed) return false;
  const a = normalizeEmail(email);
  const b = normalizeEmail(allowed);
  return a.length > 0 && a === b;
}
