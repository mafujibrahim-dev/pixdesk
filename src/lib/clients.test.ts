import { describe, expect, it } from "vitest";
import { countryName, defaultTimezone, flag } from "./countries";
import { findDuplicates, normalizeCompany } from "./duplicates";
import { parsePhone, phoneCountryMismatch, whatsappLink } from "./phone";

describe("phone / country check", () => {
  it("parses international and national numbers to E.164", () => {
    expect(parsePhone("+44 7700 900123")?.e164).toBe("+447700900123");
    expect(parsePhone("07700 900123", "GB")?.e164).toBe("+447700900123");
    expect(parsePhone("01712-345678", "BD")?.e164).toBe("+8801712345678");
    expect(parsePhone("   ")).toBeNull();
    expect(parsePhone("abc")).toBeNull();
  });

  it("warns when a UK number belongs to a US client", () => {
    const uk = parsePhone("+44 7700 900123")!;
    expect(phoneCountryMismatch(uk, "US")).toBe(true);
    expect(phoneCountryMismatch(uk, "GB")).toBe(false);
    // Unassigned test numbers still name a country.
    expect(parsePhone("+44 7700 900999")?.country).toBe("GB");
  });

  it("does not warn for shared calling codes (+1 US/Canada) or a missing country", () => {
    const us = parsePhone("+1 202 555 0143")!;
    expect(phoneCountryMismatch(us, "US")).toBe(false);
    expect(phoneCountryMismatch(us, "CA")).toBe(false);
    expect(phoneCountryMismatch(us, null)).toBe(false);
    expect(phoneCountryMismatch(us, "DE")).toBe(true);
  });

  it("builds WhatsApp links from digits", () => {
    expect(whatsappLink("+447700900123")).toBe("https://wa.me/447700900123");
  });
});

describe("countries", () => {
  it("knows names, default timezones and flags", () => {
    expect(countryName("BD")).toBe("Bangladesh");
    expect(defaultTimezone("GB")).toBe("Europe/London");
    expect(defaultTimezone("US")).toBe("America/New_York");
    expect(defaultTimezone("AU")).toBe("Australia/Sydney");
    expect(flag("GB")).toBe("🇬🇧");
  });
});

describe("duplicate detection", () => {
  it("normalises company names", () => {
    expect(normalizeCompany("Harbour & Co. Ltd")).toBe("harbour");
    expect(normalizeCompany("harbour and co")).toBe("harbour");
    expect(normalizeCompany("Harbour & Co Candles")).toBe("harbour and co candles");
    expect(normalizeCompany("Lumen Studio B.V.")).toBe("lumen studio");
    expect(normalizeCompany("  Vogel Outdoor GmbH ")).toBe("vogel outdoor");
    expect(normalizeCompany("Company")).toBe("company");
  });

  const existing = [
    {
      id: "1",
      name: "Harbour",
      company: "Harbour & Co Candles Ltd",
      email: "Ops@Harbour.example",
      phone: "+447700900123",
    },
    { id: "2", name: "Mesa", company: "Mesa Pet Supply", email: null, phone: null },
  ];

  it("matches on email (any case), phone or company", () => {
    expect(findDuplicates({ name: "X", email: "ops@harbour.example " }, existing)).toEqual([
      { id: "1", name: "Harbour", reasons: ["email"] },
    ]);
    expect(findDuplicates({ name: "X", phone: "+447700900123" }, existing)[0]?.reasons).toEqual([
      "phone",
    ]);
    expect(findDuplicates({ name: "X", company: "mesa pet supply inc." }, existing)[0]?.id).toBe(
      "2",
    );
  });

  it("ignores the client being edited and empty fields", () => {
    expect(
      findDuplicates({ id: "1", name: "Harbour", email: "ops@harbour.example" }, existing),
    ).toEqual([]);
    expect(findDuplicates({ name: "New", email: "", phone: null, company: "" }, existing)).toEqual(
      [],
    );
  });
});
