import { describe, expect, it } from "vitest";
import { BACKUP_TABLES, NOT_BACKED_UP } from "./backup-format";
import {
  columnsOf,
  comparable,
  kindOf,
  mysqlRow,
  portableRow,
  sameRows,
  storedColumns,
  toInstantIso,
} from "./backup-rows";

const col = (table: string, name: string) => {
  const c = storedColumns(table).find((x) => x.name === name);
  if (!c) throw new Error(`${table}.${name} missing`);
  return c;
};

describe("backup rows", () => {
  it("knows every table that is backed up or copied", () => {
    for (const t of [...BACKUP_TABLES, ...NOT_BACKED_UP])
      expect(storedColumns(t).length).toBeGreaterThan(2);
  });

  it("leaves the generated running flag out", () => {
    expect(storedColumns("time_entries").map((c) => c.name)).not.toContain("is_running");
  });

  it("keeps money and rates exact, as text", () => {
    expect(kindOf(col("payments", "gross_minor"))).toBe("text");
    expect(kindOf(col("payments", "rate_to_bdt"))).toBe("text");
    expect(kindOf(col("payments", "received_on"))).toBe("day");
    expect(kindOf(col("payments", "created_at"))).toBe("instant");
    expect(kindOf(col("clients", "tags"))).toBe("json");
    expect(kindOf(col("time_entries", "billable"))).toBe("bool");
    expect(kindOf(col("time_entries", "seconds"))).toBe("int");
  });

  it("reads times from MySQL, Postgres and ISO the same way", () => {
    const want = "2026-12-19T20:13:27.891Z";
    expect(toInstantIso("2026-12-19 20:13:27.891")).toBe(want);
    expect(toInstantIso("2026-12-19 20:13:27.891234+00")).toBe(want);
    expect(toInstantIso("2026-12-20 02:13:27.891+06")).toBe(want);
    expect(toInstantIso("2026-12-19T20:13:27.891999+00:00")).toBe(want);
    expect(toInstantIso(new Date(want))).toBe(want);
    expect(() => toInstantIso("soon")).toThrow();
  });

  it("turns a Postgres text row into portable form and back into MySQL values", () => {
    const pg = {
      id: "6f1c2b0e-8d1a-4c39-9a51-2f0e5d7c1a10",
      owner_id: "0b9d8f3e-2c4a-4e6b-8a1d-5f7e9c3b2a01",
      name: "Hannah Lopez",
      tags: '["design", "বাংলা"]',
      stage: "won",
      expected_value_minor: "9007199254740993",
      is_demo: "false",
      created_at: "2026-12-19 20:13:27.891234+00",
      won_at: null,
    };
    const columns = storedColumns("clients").filter((c) => c.name in pg);
    const row = portableRow(columns, pg, "text");
    expect(row).toMatchObject({
      tags: ["design", "বাংলা"],
      expected_value_minor: "9007199254740993",
      is_demo: false,
      created_at: "2026-12-19T20:13:27.891Z",
      won_at: null,
    });
    const values = mysqlRow(columns, row);
    const at = (name: string) => values[columns.findIndex((c) => c.name === name)];
    expect(at("tags")).toBe('["design","বাংলা"]');
    expect(at("is_demo")).toBe(0);
    expect(at("created_at")).toBe("2026-12-19 20:13:27.891");
    expect(at("expected_value_minor")).toBe("9007199254740993");

    // What mysql2 then returns (times as text, booleans as 0/1, JSON already parsed) reads back
    // the same.
    const returned = Object.fromEntries(
      columns.map((c, i) => [
        c.name,
        c.name === "tags" ? JSON.parse(String(values[i])) : values[i],
      ]),
    );
    expect(portableRow(columns, returned)).toEqual(row);
  });

  it("refuses columns the schema doesn't have, and fills only those a row has", () => {
    expect(() => columnsOf("clients", { id: "x", nickname: "y" })).toThrow(/nickname/);
    expect(columnsOf("clients", { id: "x", name: "y" }).map((c) => c.name)).toEqual(["id", "name"]);
  });

  it("compares values from either backup format", () => {
    expect(comparable("2026-12-19 20:13:27.891+00")).toBe("2026-12-19T20:13:27.891Z");
    expect(comparable("121.5000000000")).toBe("121.5");
    expect(comparable(121.5)).toBe("121.5");
    expect(comparable({ b: 1, a: [true] })).toEqual({ a: ["true"], b: "1" });
    const a = [
      { id: "1", n: "10" },
      { id: "2", n: "20" },
    ];
    const b = [
      { id: "2", n: 20 },
      { id: "1", n: "10.00" },
    ];
    expect(sameRows(["id", "n"], a, b)).toBe(true);
    expect(sameRows(["id", "n"], a, [{ id: "1", n: "10" }])).toBe(false);
  });
});

describe("JSON values", () => {
  const activityAfter = storedColumns("activity_log").find((c) => c.name === "after")!;

  it("keeps a JSON string as a string, whichever way it was read", () => {
    // mysql2 hands back "proposal_sent" for the JSON value "proposal_sent"; Postgres ::text
    // gives the JSON text with quotes. Both are the same string.
    expect(portableRow([activityAfter], { after: "proposal_sent" })).toEqual({
      after: "proposal_sent",
    });
    expect(portableRow([activityAfter], { after: '"proposal_sent"' }, "text")).toEqual({
      after: "proposal_sent",
    });
    // A string that looks like JSON stays a string too.
    expect(portableRow([activityAfter], { after: "[1]" })).toEqual({ after: "[1]" });
    expect(mysqlRow([activityAfter], { after: "[1]" })).toEqual(['"[1]"']);
  });
});
