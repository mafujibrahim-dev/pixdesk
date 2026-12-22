/**
 * "This browser has signed in before": a random id with a signature, set when a sign-in is
 * finished and kept for a year. It opens nothing. It only gives the browser its own attempt
 * limit, so a stranger guessing passwords can't use up yours and lock you out.
 */
export const DEVICE_COOKIE = "pixdesk_device";
export const DEVICE_DAYS = 365;

const text = new TextEncoder();
const FORM = /^([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\.([0-9a-f]{64})$/;

/** Its own label, so it can't be mixed up with a session signature made with the same key. */
const payload = (id: string) => text.encode(`known device:${id}`);

export async function signDevice(id: string, key: CryptoKey): Promise<string> {
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, payload(id)));
  return `${id}.${[...mac].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** The device id if the cookie is genuine, otherwise null. */
export async function readDevice(cookie: string | undefined, key: CryptoKey) {
  const m = FORM.exec(cookie ?? "");
  if (!m) return null;
  const mac = Uint8Array.from(m[2]!.match(/../g)!, (h) => parseInt(h, 16));
  return (await crypto.subtle.verify("HMAC", key, mac, payload(m[1]!))) ? m[1]! : null;
}
