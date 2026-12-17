import { describe, expect, it } from "vitest";
import { buildDbUrls, upsertEnv } from "./env-file";

const COPIED =
  "postgresql://postgres.abcdefghij:[YOUR-PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:6543/postgres";

describe("buildDbUrls", () => {
  it("inserts the password and builds both pooler URLs", () => {
    expect(buildDbUrls(COPIED, "s3cret")).toEqual({
      pooled:
        "postgresql://postgres.abcdefghij:s3cret@aws-0-ap-south-1.pooler.supabase.com:6543/postgres",
      direct:
        "postgresql://postgres.abcdefghij:s3cret@aws-0-ap-south-1.pooler.supabase.com:5432/postgres",
    });
  });

  it("percent-encodes special characters in the password", () => {
    const { pooled } = buildDbUrls(COPIED, "p@ss#w/rd:?%");
    expect(pooled).toContain(":p%40ss%23w%2Frd%3A%3F%25@aws-0");
  });

  it("accepts the session pooler string too, and trims quotes and spaces", () => {
    const session = ` "${COPIED.replace(":6543/", ":5432/")}" `;
    const urls = buildDbUrls(session, "x");
    expect(urls.pooled.endsWith(":6543/postgres")).toBe(true);
    expect(urls.direct.endsWith(":5432/postgres")).toBe(true);
  });

  it("rejects the IPv6-only direct connection and junk", () => {
    expect(() =>
      buildDbUrls(
        "postgresql://postgres:[YOUR-PASSWORD]@db.abcdefghij.supabase.co:5432/postgres",
        "x",
      ),
    ).toThrow(/Direct connection/);
    expect(() => buildDbUrls("hello", "x")).toThrow(/connection string/);
    expect(() => buildDbUrls(COPIED, "")).toThrow(/empty/);
  });
});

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
