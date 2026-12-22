import { is } from "drizzle-orm";
import { getTableConfig, MySqlTable } from "drizzle-orm/mysql-core";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import {
  AUTH_TABLES,
  BACKUP_TABLES,
  checkBackup,
  mysqlMigrationsFor,
  csvTable,
  dhakaText,
  minorText,
  NOT_BACKED_UP,
  toCsv,
} from "./backup-format";

describe("backup tables", () => {
  it("cover every table that has an owner", () => {
    const owned = (Object.values(schema) as unknown[])
      .filter((v): v is MySqlTable => is(v, MySqlTable))
      .map((tb) => getTableConfig(tb))
      .filter((c) => c.columns.some((col) => col.name === "owner_id"))
      .map((c) => c.name)
      .sort();
    expect([...BACKUP_TABLES, ...NOT_BACKED_UP, ...AUTH_TABLES].sort()).toEqual(owned);
  });
  it("list parents before children", () => {
    const at = (t: string) => BACKUP_TABLES.indexOf(t as never);
    for (const [child, parent] of [
      ["projects", "clients"],
      ["tasks", "projects"],
      ["invoice_items", "invoices"],
      ["invoices", "retainers"],
      ["payments", "invoices"],
      ["revisions", "invoice_items"],
      ["time_entries", "invoice_items"],
      ["vault_entries", "clients"],
      ["clients", "lead_sources"],
      ["projects", "project_statuses"],
    ]) {
      expect(at(child!)).toBeGreaterThan(at(parent!));
    }
  });
});

describe("checkBackup", () => {
  const base = {
    format: "pixdesk-backup",
    version: 1,
    migrations: 5,
    takenAt: "",
    ownerId: "o",
    counts: {},
  };
  it("accepts a good file and rejects others", () => {
    expect(checkBackup({ ...base, tables: { clients: [{ owner_id: "o" }] } }).ok).toBe(true);
    expect(checkBackup({ nope: 1 }).ok).toBe(false);
    expect(checkBackup({ ...base, tables: { users: [] } }).ok).toBe(false);
    expect(checkBackup({ ...base, tables: { clients: [{ owner_id: "x" }] } }).ok).toBe(false);
    expect(checkBackup({ ...base, version: 3, tables: {} }).ok).toBe(false);
  });

  it("restores a Postgres backup (version 1, 11 migrations) into MySQL at 3", () => {
    expect(mysqlMigrationsFor({ version: 1, migrations: 11 })).toBe(3);
    expect(mysqlMigrationsFor({ version: 1, migrations: 9 })).toBeNull();
    expect(mysqlMigrationsFor({ version: 2, migrations: 4 })).toBe(4);
    // A full copy also carries the outbox and Telegram tables.
    expect(checkBackup({ ...base, tables: { webhook_events: [{ owner_id: "o" }] } }).ok).toBe(true);
  });
});

describe("acceptance: CSV export with money as decimals plus currency, Dhaka times, no secrets", () => {
  it("formats money, percents, times and hides ciphertext", () => {
    const { header, cells } = csvTable([
      {
        id: "1",
        owner_id: "o",
        currency: "USD",
        gross_minor: "123456",
        gross_bdt_minor: "-5",
        reporting_currency: "GBP",
        net_reporting_minor: null,
        tax_bp: 750,
        created_at: "2026-12-17 11:00:00+00",
        received_on: "2026-12-17",
        tags: ["a", "b"],
      },
    ]);
    expect(header).toEqual([
      "id",
      "currency",
      "gross",
      "gross_bdt",
      "gross_bdt_currency",
      "reporting_currency",
      "net_reporting",
      "net_reporting_currency",
      "tax_percent",
      "created_at_dhaka",
      "received_on",
      "tags",
    ]);
    expect(cells[0]).toEqual([
      "1",
      "USD",
      "1234.56",
      "-0.05",
      "BDT",
      "GBP",
      "",
      "",
      "7.5",
      "2026-12-17 17:00",
      "2026-12-17",
      "a; b",
    ]);
    const vault = csvTable([
      { id: "v", owner_id: "o", platform: "stape", secret_cipher: "v1.x.y", notes_cipher: null },
    ]);
    expect(vault.header).toEqual(["id", "platform", "has_secret"]);
    expect(vault.cells[0]).toEqual(["v", "stape", "true"]);
  });
  it("escapes CSV and blocks spreadsheet formulas", () => {
    const csv = toCsv(
      ["a", "b"],
      [
        ["x, y", '=HYPERLINK("e")'],
        ["-12.50", 'say "hi"'],
      ],
    );
    expect(csv).toBe('\uFEFFa,b\r\n"x, y","\'=HYPERLINK(""e"")"\r\n-12.50,"say ""hi"""\r\n');
  });
  it("helpers", () => {
    expect(minorText("7")).toBe("0.07");
    expect(minorText(null)).toBe("");
    expect(dhakaText("2026-12-31T20:30:00.000Z")).toBe("2027-01-01 02:30");
  });
});
