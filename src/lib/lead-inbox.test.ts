import { describe, expect, it } from "vitest";
import { leadNote, parseLead, type ParsedLead } from "./lead-inbox";

const lead = (x: unknown) => parseLead(x) as ParsedLead;

describe("lead inbox parsing", () => {
  it("reads a website form with common field names", () => {
    const l = lead({
      "Full Name": "Jane Cooper",
      "Email Address": "jane@coopercandles.co.uk",
      phone_number: "+44 20 7946 0958",
      company: "Cooper Candles",
      Message: "Need GA4 + Meta CAPI",
      budget: "£500",
      country: "gb",
    });
    expect(l).toMatchObject({
      name: "Jane Cooper",
      email: "jane@coopercandles.co.uk",
      phone: "+44 20 7946 0958",
      company: "Cooper Candles",
      message: "Need GA4 + Meta CAPI",
      country: "GB",
      spam: false,
    });
    expect(l.extras).toEqual([["budget", "£500"]]);
  });

  it("joins first and last name, and falls back to the email", () => {
    expect(lead({ first_name: "Ana", last_name: "Silva", email: "a@x.pt" }).name).toBe("Ana Silva");
    expect(lead({ email: "sam@shop.com" }).name).toBe("sam");
    expect(lead({ phone: "01711-000000" }).name).toBe("01711-000000");
  });

  it("keeps a country name that isn't a code as an extra", () => {
    const l = lead({ name: "X", email: "x@y.com", country: "Germany" });
    expect(l.country).toBeNull();
    expect(l.extras).toContainEqual(["Country", "Germany"]);
  });

  it("flags the honeypot and refuses posts with no way to reach anyone", () => {
    expect(lead({ name: "Bot", email: "b@b.com", _hp: "http://spam" }).spam).toBe(true);
    expect(parseLead({ name: "Only a name" })).toEqual({ error: "no_contact" });
    expect(parseLead(null)).toEqual({ error: "empty" });
    expect(parseLead([1, 2])).toEqual({ error: "empty" });
  });

  it("reads a Calendly booking", () => {
    const l = lead({
      event: "invitee.created",
      payload: {
        name: "Tom Becker",
        email: "tom@becker.de",
        text_reminder_number: "+49 151 2345678",
        scheduled_event: { name: "Tracking audit call", start_time: "2026-12-22T10:00:00.000000Z" },
        questions_and_answers: [
          { question: "Company name", answer: "Becker Outdoor" },
          { question: "What do you need help with?", answer: "Server-side GTM" },
        ],
      },
    });
    expect(l).toMatchObject({
      name: "Tom Becker",
      email: "tom@becker.de",
      phone: "+49 151 2345678",
      company: "Becker Outdoor",
      source: "Calendly",
    });
    expect(l.followUpAt?.toISOString()).toBe("2026-12-22T10:00:00.000Z");
    expect(l.extras).toContainEqual(["What do you need help with?", "Server-side GTM"]);
  });

  it("writes a readable note", () => {
    const note = leadNote(
      lead({ name: "Jane", email: "j@x.com", message: "Hi", budget: "500" }),
      "Via Website form",
    );
    expect(note).toBe("Via Website form\n\nHi\n\nName: Jane\nEmail: j@x.com\nbudget: 500");
  });
});
