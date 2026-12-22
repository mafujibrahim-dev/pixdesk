import { describe, expect, it } from "vitest";
import { readDevice, signDevice } from "./device-cookie";
import { newSessionToken, readSession, sessionKey, signSession } from "./session-cookie";

const key = () => sessionKey(Buffer.alloc(32, 7).toString("base64url"));

describe("known-device cookie", () => {
  it("reads back its own id", async () => {
    const id = crypto.randomUUID();
    expect(await readDevice(await signDevice(id, await key()), await key())).toBe(id);
  });

  it("refuses another id, another key and garbage", async () => {
    const cookie = await signDevice(crypto.randomUUID(), await key());
    const mac = cookie.split(".")[1];
    expect(await readDevice(`${crypto.randomUUID()}.${mac}`, await key())).toBeNull();
    const other = await sessionKey(Buffer.alloc(32, 8).toString("base64url"));
    expect(await readDevice(cookie, other)).toBeNull();
    expect(await readDevice("x", await key())).toBeNull();
    expect(await readDevice(undefined, await key())).toBeNull();
  });

  it("can't stand in for a session, nor a session for it", async () => {
    const device = await signDevice(crypto.randomUUID(), await key());
    expect(await readSession(device, await key())).toBeNull();
    const session = await signSession(
      { token: newSessionToken(), stage: "ok", expires: Date.now() + 60_000 },
      await key(),
    );
    expect(await readDevice(session, await key())).toBeNull();
  });
});
