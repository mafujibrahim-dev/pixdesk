/**
 * Passwords: bcrypt (bcryptjs, plain JavaScript). The hash copied from Supabase is bcrypt too, so
 * your existing password keeps working. Pure, shared by the app and the scripts.
 */
import { compare, hash } from "bcryptjs";

export const PASSWORD_MIN_LENGTH = 12;
/** bcrypt only reads the first 72 bytes; longer passwords would silently lose their end. */
export const PASSWORD_MAX_BYTES = 72;
const COST = 12;

/** A hash of random text nobody knows: checked when there's no account, so timing gives nothing away. */
const NOBODY = "$2b$12$jDBjuj6rlTlj4bH7Q59hP.HmbixdzUqW/mvj/5PLYVIgvtGFBEaQ2";

/** Why a new password can't be used, or null when it's fine. */
export function passwordProblem(password: string): "short" | "long" | null {
  if ([...password].length < PASSWORD_MIN_LENGTH) return "short";
  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_BYTES) return "long";
  return null;
}

export function hashPassword(password: string): Promise<string> {
  return hash(password, COST);
}

/** True when `password` matches `stored`. Takes as long when there's no stored hash. */
export async function checkPassword(password: string, stored: string | null | undefined) {
  if (!stored || !/^\$2[aby]\$\d\d\$/.test(stored)) {
    await compare(password, NOBODY);
    return false;
  }
  return compare(password, stored);
}
