/**
 * Duplicate-client detection: same email, same phone, or the same company once legal suffixes,
 * punctuation and case are ignored ("Harbour & Co. Ltd" = "harbour and co").
 */

const SUFFIXES = [
  "ltd",
  "limited",
  "llc",
  "inc",
  "incorporated",
  "corp",
  "corporation",
  "co",
  "company",
  "gmbh",
  "ag",
  "bv",
  "nv",
  "sa",
  "sas",
  "srl",
  "plc",
  "pvt",
  "private",
  "pty",
  "ab",
  "oy",
  "as",
  "aps",
  "kg",
  "ug",
];

export function normalizeCompany(name: string | null | undefined): string {
  if (!name) return "";
  const words = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\b([a-z])\.(?=[a-z]\.)/g, "$1") // b.v. → bv
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  // Strip legal suffixes from the end only ("Company Ltd" → "company", but "Co-op Foods" stays).
  while (words.length > 1 && SUFFIXES.includes(words[words.length - 1]!)) words.pop();
  if (words.length > 1 && words[words.length - 1] === "and") words.pop();
  return words.join(" ");
}

export function normalizeEmail(email: string | null | undefined): string {
  return email?.trim().toLowerCase() ?? "";
}

export type DuplicateReason = "email" | "phone" | "company";
export type DuplicateCandidate = {
  id?: string;
  name: string;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
};
export type DuplicateMatch = { id: string; name: string; reasons: DuplicateReason[] };

export function findDuplicates(
  candidate: DuplicateCandidate,
  existing: (DuplicateCandidate & { id: string })[],
): DuplicateMatch[] {
  const email = normalizeEmail(candidate.email);
  const phone = candidate.phone ?? "";
  const company = normalizeCompany(candidate.company);
  const matches: DuplicateMatch[] = [];
  for (const other of existing) {
    if (other.id === candidate.id) continue;
    const reasons: DuplicateReason[] = [];
    if (email && normalizeEmail(other.email) === email) reasons.push("email");
    if (phone && other.phone === phone) reasons.push("phone");
    if (company && normalizeCompany(other.company) === company) reasons.push("company");
    if (reasons.length) matches.push({ id: other.id, name: other.name, reasons });
  }
  return matches;
}
