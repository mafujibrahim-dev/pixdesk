import { describe, expect, it } from "vitest";
import { toCsv } from "./backup-format";
import { parseCsv } from "./csv-parse";
import {
  guessMapping,
  parseCountry,
  parseImportAmount,
  parseImportDay,
  parsePricing,
  parseStage,
  tagsText,
} from "./import";

describe("CSV reading", () => {
  it("reads what the exporter writes (BOM, quotes, newlines in a cell)", () => {
    const csv = toCsv(
      ["name", "notes", "tags"],
      [
        ["Jane, Cooper", 'Said "yes"\nCall back Monday', "a; b"],
        ["৳ Bangla নাম", "", ""],
      ],
    );
    const { header, rows } = parseCsv(csv);
    expect(header).toEqual(["name", "notes", "tags"]);
    expect(rows).toEqual([
      ["Jane, Cooper", 'Said "yes"\nCall back Monday', "a; b"],
      ["৳ Bangla নাম", "", ""],
    ]);
  });

  it("detects Excel's semicolons and tabs, pads short rows, drops blank lines", () => {
    expect(parseCsv("name;email\nJane;j@x.com\n\nTom").rows).toEqual([
      ["Jane", "j@x.com"],
      ["Tom", ""],
    ]);
    expect(parseCsv("name\temail\r\nJane\tj@x.com\r\n").rows).toEqual([["Jane", "j@x.com"]]);
  });
});

describe("column mapping", () => {
  it("maps PixDesk's own export columns", () => {
    const m = guessMapping(
      [
        "id",
        "name",
        "company",
        "email",
        "phone",
        "stage",
        "expected_value",
        "expected_value_currency",
        "next_follow_up_at_dhaka",
        "tags",
      ],
      "clients",
    );
    expect(m).toMatchObject({
      name: 1,
      company: 2,
      email: 3,
      stage: 5,
      expectedValue: 6,
      expectedCurrency: 7,
      nextFollowUp: 8,
      tags: 9,
    });
  });

  it("maps common spreadsheet names, each column once", () => {
    const m = guessMapping(
      ["Client Name", "Date", "Amount", "Currency", "Fee", "Invoice #"],
      "payments",
    );
    expect(m).toMatchObject({
      client: 0,
      receivedOn: 1,
      gross: 2,
      currency: 3,
      platformFee: 4,
      invoice: 5,
    });
    const p = guessMapping(["Project", "Customer", "Price"], "projects");
    expect(p).toMatchObject({ title: 0, client: 1, value: 2 });
  });
});

describe("value readers", () => {
  it("reads days the way spreadsheets write them", () => {
    expect(parseImportDay("2026-12-19")).toBe("2026-12-19");
    expect(parseImportDay("2026-12-19 10:00:00")).toBe("2026-12-19");
    expect(parseImportDay("19/12/2026")).toBe("2026-12-19");
    expect(parseImportDay("05/12/2026")).toBe("2026-12-05"); // day first
    expect(parseImportDay("12/31/2026")).toBe("2026-12-31"); // month first only when it must be
    expect(parseImportDay("19.12.26")).toBe("2026-12-19");
    expect(parseImportDay("19 Dec 2026")).toBe("2026-12-19");
    expect(parseImportDay("December 19, 2026")).toBe("2026-12-19");
    expect(parseImportDay("31/02/2026")).toBeNull();
    expect(parseImportDay("soon")).toBeNull();
  });

  it("reads amounts with symbols, codes and separators", () => {
    expect(parseImportAmount("$1,250.50")).toEqual({ amount: "1250.50", currency: "USD" });
    expect(parseImportAmount("1.250,50 EUR")).toEqual({ amount: "1250.50", currency: "EUR" });
    expect(parseImportAmount("৳ 60,000")).toEqual({ amount: "60000", currency: "BDT" });
    expect(parseImportAmount("400")).toEqual({ amount: "400", currency: null });
    expect(parseImportAmount("£12,5")).toEqual({ amount: "12.5", currency: "GBP" });
    expect(parseImportAmount("12.345")).toBeNull();
    expect(parseImportAmount("free")).toBeNull();
  });

  it("reads stages, pricing, countries and tags", () => {
    expect(parseStage("Proposal sent")).toBe("proposal_sent");
    expect(parseStage("won")).toBe("won");
    expect(parseStage("Client")).toBe("won");
    expect(parseStage("maybe")).toBeNull();
    expect(parsePricing("Hourly")).toBe("hourly");
    expect(parsePricing("Fixed price")).toBe("fixed");
    expect(parseCountry("uk")).toBe("GB");
    expect(parseCountry("Germany")).toBe("DE");
    expect(parseCountry("bd")).toBe("BD");
    expect(parseCountry("Atlantis")).toBeNull();
    expect(tagsText("seo; shopify | retainer")).toBe("seo, shopify, retainer");
  });
});
