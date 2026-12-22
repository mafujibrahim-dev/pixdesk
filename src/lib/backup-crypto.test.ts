import { gunzipSync, gzipSync, strFromU8, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { isSealedBackup, openBackup, sealBackup } from "./backup-crypto";

const k1 = { version: 1, key: Buffer.alloc(32, 1) };
const k2 = { version: 2, key: Buffer.alloc(32, 2) };
const gz = gzipSync(strToU8(JSON.stringify({ format: "pixdesk-backup", note: "বাংলা ৳" })));

describe("encrypted backup copy", () => {
  it("round-trips, and the content isn't readable", () => {
    const sealed = sealBackup(gz, k1);
    expect(isSealedBackup(sealed)).toBe(true);
    expect(isSealedBackup(gz)).toBe(false);
    expect(Buffer.from(sealed).includes(Buffer.from(gz.subarray(10, 30)))).toBe(false);
    const back = openBackup(sealed, [k1]);
    expect(JSON.parse(strFromU8(gunzipSync(back))).note).toBe("বাংলা ৳");
  });

  it("finds the key by version during a rotation", () => {
    const sealed = sealBackup(gz, k1);
    expect(openBackup(sealed, [k2, k1])).toEqual(Buffer.from(gz));
    expect(() => openBackup(sealed, [k2])).toThrow(/version 1/);
  });

  it("refuses a changed byte or the wrong key", () => {
    const sealed = Buffer.from(sealBackup(gz, k1));
    sealed[sealed.length - 20]! ^= 1;
    expect(() => openBackup(sealed, [k1])).toThrow(/can't be read/);
    const other = { version: 1, key: Buffer.alloc(32, 9) };
    expect(() => openBackup(sealBackup(gz, k1), [other])).toThrow(/can't be read/);
    expect(() => openBackup(gz, [k1])).toThrow(/isn't an encrypted/);
  });
});
