import { describe, expect, it } from "vitest";
import {
  alertKindOf,
  buildDigest,
  digestDue,
  escapeHtml,
  isQuietHour,
  parseCommand,
  parseLeadCommand,
  parsePaid,
  splitDue,
  type DigestData,
} from "./telegram";

describe("Telegram commands", () => {
  it("reads commands, with or without the bot's name", () => {
    expect(parseCommand("/task Fix GTM for Acme")).toEqual({
      cmd: "task",
      args: "Fix GTM for Acme",
    });
    expect(parseCommand("/today@PixDeskBot")).toEqual({ cmd: "today", args: "" });
    expect(parseCommand("/START abc123")).toEqual({ cmd: "start", args: "abc123" });
    expect(parseCommand("hello")).toBeNull();
  });

  // 2026-12-19 is a Saturday.
  const today = "2026-12-19";
  it("splits a trailing due date off a task", () => {
    expect(splitDue("Send audit to Acme tomorrow", today)).toEqual({
      title: "Send audit to Acme",
      due: "2026-12-20",
    });
    expect(splitDue("Call Hannah today", today).due).toBe(today);
    expect(splitDue("Invoice Marcus on fri", today)).toEqual({
      title: "Invoice Marcus",
      due: "2026-12-25",
    });
    expect(splitDue("Weekly report sat", today).due).toBe("2026-12-26"); // same weekday: next week
    expect(splitDue("Renew domain by 25 dec", today)).toEqual({
      title: "Renew domain",
      due: "2026-12-25",
    });
    expect(splitDue("Tax filing jan 5", today).due).toBe("2027-01-05");
    expect(splitDue("Pay rent 1/1", today).due).toBe("2027-01-01");
    expect(splitDue("Launch 2027-02-01", today).due).toBe("2027-02-01");
    expect(splitDue("Read the 31/2 notes", today)).toEqual({
      title: "Read the 31/2 notes",
      due: null,
    });
    expect(splitDue("Fix GTM", today)).toEqual({ title: "Fix GTM", due: null });
    expect(splitDue("tomorrow", today)).toEqual({ title: "tomorrow", due: null }); // nothing left
  });

  it("reads /paid amounts and currencies", () => {
    expect(parsePaid("acme $500")).toEqual({ client: "acme", amount: "500", currency: "USD" });
    expect(parsePaid("Hannah Lopez 400 GBP")).toEqual({
      client: "Hannah Lopez",
      amount: "400",
      currency: "GBP",
    });
    expect(parsePaid("hannah gbp 400")).toEqual({
      client: "hannah",
      amount: "400",
      currency: "GBP",
    });
    expect(parsePaid("dhaka threads ৳15,000")).toEqual({
      client: "dhaka threads",
      amount: "15000",
      currency: "BDT",
    });
    expect(parsePaid("dhaka threads 5000tk")).toEqual({
      client: "dhaka threads",
      amount: "5000",
      currency: "BDT",
    });
    expect(parsePaid("lukas €1,250.50")).toEqual({
      client: "lukas",
      amount: "1250.50",
      currency: "EUR",
    });
    expect(parsePaid("marcus 750")).toEqual({ client: "marcus", amount: "750", currency: null });
    expect(parsePaid("500")).toEqual({ error: "format" });
    expect(parsePaid("acme lots")).toEqual({ error: "format" });
    expect(parsePaid("acme 0")).toEqual({ error: "format" });
    expect(parsePaid("acme 50xyz")).toEqual({ error: "format" });
  });

  it("reads /lead name, email and phone in any order", () => {
    expect(parseLeadCommand("Jane Cooper jane@shop.com +44 20 7946 0958")).toEqual({
      name: "Jane Cooper",
      email: "jane@shop.com",
      phone: "+44 20 7946 0958",
    });
    expect(parseLeadCommand("Tanvir 01711-000000")).toEqual({
      name: "Tanvir",
      email: null,
      phone: "01711-000000",
    });
    expect(parseLeadCommand("Just A Name")).toEqual({
      name: "Just A Name",
      email: null,
      phone: null,
    });
  });
});

describe("Telegram alerts and digest", () => {
  it("maps bell reminders to alert kinds", () => {
    expect(alertKindOf("task_due_today", true)).toBe("urgent_tasks");
    expect(alertKindOf("task_due_today", false)).toBeNull();
    expect(alertKindOf("deadline_overdue", false)).toBe("deadlines");
    expect(alertKindOf("deadline_soon", false)).toBeNull();
    expect(alertKindOf("new_lead", false)).toBe("leads");
    expect(alertKindOf("follow_up", false)).toBeNull();
  });

  it("keeps 22:00–08:00 quiet", () => {
    expect(isQuietHour(22 * 60)).toBe(true);
    expect(isQuietHour(7 * 60 + 59)).toBe(true);
    expect(isQuietHour(8 * 60)).toBe(false);
    expect(isQuietHour(21 * 60 + 59)).toBe(false);
  });

  it("sends the digest once, from its time, on work days (or when something is overdue)", () => {
    const base = {
      minutes: 9 * 60,
      digestMinutes: 9 * 60,
      weekday: 0,
      days: [0, 1, 2, 3, 4],
      alsoWhenOverdue: true,
      hasOverdue: false,
      sentToday: false,
    };
    expect(digestDue(base)).toBe(true);
    expect(digestDue({ ...base, minutes: 8 * 60 + 59 })).toBe(false);
    expect(digestDue({ ...base, sentToday: true })).toBe(false);
    expect(digestDue({ ...base, weekday: 5 })).toBe(false); // Friday off
    expect(digestDue({ ...base, weekday: 5, hasOverdue: true })).toBe(true);
    expect(digestDue({ ...base, weekday: 5, hasOverdue: true, alsoWhenOverdue: false })).toBe(
      false,
    );
  });

  const data: DigestData = {
    heading: "☀️ Good morning",
    dateLabel: "Sun, 20 Dec",
    today: [{ title: "Send <audit>", client: "Acme & Co", important: true, time: "17:00" }],
    overdue: [],
    followUps: [{ name: "Jane", company: null }],
    deadlines: [],
    money: {
      openCount: 2,
      dueLabel: "৳1,20,000",
      overdue: [{ number: "PIX-2026-001", client: "Hannah", amount: "$500.00", days: 3 }],
    },
    timer: null,
    appUrl: "https://desk.example.com",
  };

  it("builds a short HTML digest, escaping text", () => {
    const text = buildDigest(data);
    expect(text.startsWith("<b>☀️ Good morning</b> · Sun, 20 Dec")).toBe(true);
    expect(text).toContain(
      "📋 <b>Today (1)</b>\n• 🔴 17:00 Send &lt;audit&gt; <i>· Acme &amp; Co</i>",
    );
    expect(text).toContain("📞 <b>Follow-ups (1)</b>\n• Jane");
    expect(text).toContain("💰 <b>Money due</b>: 2 open invoices, ৳1,20,000");
    expect(text).toContain("PIX-2026-001 · Hannah · $500.00 · 3d overdue");
    expect(text).not.toContain("Overdue (0)");
    expect(text).toContain('<a href="https://desk.example.com/my-day">Open My Day</a>');
  });

  it("says so when nothing is due, and caps long lists", () => {
    const empty = buildDigest({
      ...data,
      today: [],
      followUps: [],
      money: { openCount: 0, dueLabel: null, overdue: [] },
    });
    expect(empty).toContain("Nothing due today.");
    const many = buildDigest({
      ...data,
      followUps: Array.from({ length: 12 }, (_, i) => ({ name: `C${i}`, company: null })),
    });
    expect(many).toContain("…and 4 more");
    expect(escapeHtml("a<b>&c")).toBe("a&lt;b&gt;&amp;c");
  });
});
