import { describe, expect, it } from "vitest";
import { upsertEnv } from "./env-file";

describe("upsertEnv", () => {
  it("replaces existing keys, keeps comments and appends new keys", () => {
    const before = "# db\nDATABASE_URL=old\nOTHER=keep\n";
    const after = upsertEnv(before, { DATABASE_URL: "new", ALLOWED_EMAIL: "a@b.co" });
    expect(after).toBe("# db\nDATABASE_URL=new\nOTHER=keep\n\nALLOWED_EMAIL=a@b.co\n");
  });

  it("keeps Windows line endings", () => {
    expect(upsertEnv("A=1\r\nB=2\r\n", { B: "3" })).toBe("A=1\r\nB=3\r\n");
  });
});
