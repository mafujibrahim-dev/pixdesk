import { authenticator } from "otplib";
import { describe, expect, it } from "vitest";
import { checkPassword, hashPassword, passwordProblem } from "./password";
import {
  expiresFor,
  newSessionToken,
  readSession,
  sessionKey,
  signSession,
  tokenHash,
} from "./session-cookie";
import {
  base32Decode,
  base32Encode,
  codeAt,
  matchCode,
  newTotpSecret,
  otpauthUrl,
  stepAt,
} from "./totp";

// RFC 6238 appendix B: the SHA-1 key is the ASCII text "12345678901234567890".
const RFC_KEY = base32Encode(Buffer.from("12345678901234567890"));

describe("TOTP codes", () => {
  it("match the RFC 6238 test values", () => {
    const cases: [number, string][] = [
      [59, "94287082"],
      [1111111109, "07081804"],
      [1111111111, "14050471"],
      [1234567890, "89005924"],
      [2000000000, "69279037"],
      [20000000000, "65353130"],
    ];
    for (const [seconds, code] of cases) {
      expect(codeAt(RFC_KEY, stepAt(seconds * 1000), 8)).toBe(code);
    }
  });

  it("match what authenticator apps compute (otplib)", () => {
    const secret = newTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(codeAt(secret, stepAt(Date.now()))).toBe(authenticator.generate(secret));
  });

  it("round-trip base32 and refuse other characters", () => {
    const bytes = Buffer.from([0, 1, 2, 250, 255, 128, 64]);
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
    expect(base32Decode("gezd gnbv====")).toEqual(base32Decode("GEZDGNBV"));
    expect(() => base32Decode("GEZD1")).toThrow();
  });

  it("accept one step either side, not two", () => {
    const now = 1_766_000_000_000;
    const step = stepAt(now);
    expect(matchCode(RFC_KEY, codeAt(RFC_KEY, step), { now })).toBe(step);
    expect(matchCode(RFC_KEY, codeAt(RFC_KEY, step - 1), { now })).toBe(step - 1);
    expect(matchCode(RFC_KEY, codeAt(RFC_KEY, step + 1), { now })).toBe(step + 1);
    expect(matchCode(RFC_KEY, codeAt(RFC_KEY, step - 2), { now })).toBeNull();
    expect(
      matchCode(
        RFC_KEY,
        ` ${codeAt(RFC_KEY, step).slice(0, 3)} ${codeAt(RFC_KEY, step).slice(3)}`,
        { now },
      ),
    ).toBe(step);
    expect(matchCode(RFC_KEY, "12345", { now })).toBeNull();
    expect(matchCode(RFC_KEY, "abcdef", { now })).toBeNull();
  });

  it("work once: a code at or before the last used step is refused", () => {
    const now = 1_766_000_000_000;
    const step = stepAt(now);
    const code = codeAt(RFC_KEY, step);
    expect(matchCode(RFC_KEY, code, { now, lastUsedStep: step })).toBeNull();
    expect(matchCode(RFC_KEY, code, { now, lastUsedStep: step - 1 })).toBe(step);
    expect(
      matchCode(RFC_KEY, codeAt(RFC_KEY, step - 1), { now, lastUsedStep: step - 1 }),
    ).toBeNull();
  });

  it("build the link the QR code carries", () => {
    const url = otpauthUrl("ABC234", "me@example.com");
    expect(url).toBe(
      "otpauth://totp/PixDesk%3Ame%40example.com?secret=ABC234&issuer=PixDesk&algorithm=SHA1&digits=6&period=30",
    );
  });
});

describe("passwords", () => {
  it("check the classic bcrypt test vector ($2a$, as Supabase stored)", async () => {
    // OpenBSD bcrypt regression value for "U*U".
    const vector = "$2a$05$CCCCCCCCCCCCCCCCCCCCC.E5YPO9kmyuRGyh0XouQYb4YMJKvyOeW";
    expect(await checkPassword("U*U", vector)).toBe(true);
    expect(await checkPassword("U*V", vector)).toBe(false);
  });

  it("hash new passwords and refuse missing or broken hashes", async () => {
    const stored = await hashPassword("correct horse battery");
    expect(stored).toMatch(/^\$2b\$12\$/);
    expect(await checkPassword("correct horse battery", stored)).toBe(true);
    expect(await checkPassword("correct horse batterY", stored)).toBe(false);
    expect(await checkPassword("anything", null)).toBe(false);
    expect(await checkPassword("anything", "plain text")).toBe(false);
  }, 20_000);

  it("need 12 characters and at most 72 bytes", () => {
    expect(passwordProblem("short")).toBe("short");
    expect(passwordProblem("twelve chars")).toBeNull();
    expect(passwordProblem("৳".repeat(25))).toBe("long"); // 25 characters, 75 bytes
  });
});

describe("session cookie", () => {
  const vaultKey = Buffer.alloc(32, 7).toString("base64url");
  const now = 1_766_000_000_000;

  it("reads back what it signed, until it expires", async () => {
    const key = await sessionKey(vaultKey);
    const token = newSessionToken();
    const cookie = await signSession({ token, stage: "ok", expires: expiresFor("ok", now) }, key);
    expect(await readSession(cookie, key, now)).toEqual({
      token,
      stage: "ok",
      expires: now + 30 * 86_400_000,
    });
    expect(await readSession(cookie, key, now + 30 * 86_400_000)).toBeNull();
  });

  it("refuses a changed stage, token or expiry, and another key's signature", async () => {
    const key = await sessionKey(vaultKey);
    const token = newSessionToken();
    const cookie = await signSession({ token, stage: "mfa", expires: expiresFor("mfa", now) }, key);
    const [t, , e, mac] = cookie.split(".");
    expect(await readSession(`${t}.ok.${e}.${mac}`, key, now)).toBeNull();
    expect(await readSession(`${newSessionToken()}.mfa.${e}.${mac}`, key, now)).toBeNull();
    expect(await readSession(`${t}.mfa.${Number(e) + 1}.${mac}`, key, now)).toBeNull();
    const other = await sessionKey(Buffer.alloc(32, 8).toString("base64url"));
    expect(await readSession(cookie, other, now)).toBeNull();
    expect(await readSession("garbage", key, now)).toBeNull();
    expect(await readSession(undefined, key, now)).toBeNull();
  });

  it("gives a half-finished sign-in 10 minutes", () => {
    expect(expiresFor("mfa", now) - now).toBe(10 * 60_000);
    expect(expiresFor("setup-2fa", now) - now).toBe(10 * 60_000);
  });

  it("stores only a hash of the token", async () => {
    const token = newSessionToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await tokenHash(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(await tokenHash(token)).not.toContain(token);
  });

  it("refuses a VAULT_KEY that isn't 32 bytes", async () => {
    await expect(sessionKey("c2hvcnQ")).rejects.toThrow(/32 random bytes/);
  });
});
