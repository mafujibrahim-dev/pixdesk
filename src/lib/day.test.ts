import { describe, expect, it } from "vitest";
import type { ClientRow } from "@/server/clients";
import type { TaskRow } from "@/server/tasks";
import { followUpsDue, pipeline, quickDue, splitMyDay } from "./day";
import { likePattern, prefixPattern, snippet } from "./search-text";

// 17 Dec 2026, 15:00 in Dhaka (UTC+6) = 09:00 UTC.
const NOW = new Date("2026-12-17T09:00:00Z");
const at = (iso: string) => new Date(iso);

const task = (over: Partial<TaskRow>): TaskRow =>
  ({
    id: over.title ?? "t",
    title: "t",
    priority: "medium",
    status: "todo",
    dueAt: null,
    projectId: null,
    projectTitle: null,
    clientId: null,
    clientName: null,
    myDayOn: null,
    isRecurring: false,
    recurrenceRule: null,
    completedAt: null,
    sortOrder: 0,
    checklistDone: 0,
    checklistTotal: 0,
    ...over,
  }) as TaskRow;

const client = (over: Partial<ClientRow>): ClientRow =>
  ({
    id: over.name ?? "c",
    name: "c",
    stage: "new_lead",
    expectedMinor: null,
    expectedCurrency: null,
    nextFollowUpAt: null,
    ...over,
  }) as ClientRow;

describe("quickDue", () => {
  it("is 17:00 Dhaka before five", () => {
    expect(quickDue(NOW).toISOString()).toBe("2026-12-17T11:00:00.000Z");
  });
  it("is 23:59 Dhaka after five, so the task isn't born overdue", () => {
    expect(quickDue(at("2026-12-17T12:30:00Z")).toISOString()).toBe("2026-12-17T17:59:00.000Z");
  });
});

describe("splitMyDay", () => {
  it("puts each task in one section by Dhaka day", () => {
    const out = splitMyDay(
      [
        task({ title: "late", dueAt: at("2026-12-16T17:59:00Z") }), // 23:59 yesterday Dhaka
        task({ title: "today-late-evening", dueAt: at("2026-12-17T17:30:00Z") }), // 23:30 today Dhaka
        task({ title: "pinned", myDayOn: "2026-12-17" }),
        task({ title: "pinned-and-due", myDayOn: "2026-12-17", dueAt: at("2026-12-17T08:00:00Z") }),
        task({ title: "done", status: "done", dueAt: at("2026-12-16T10:00:00Z") }),
      ],
      NOW,
    );
    expect(out.overdue.map((t) => t.title)).toEqual(["late"]);
    expect(out.today.map((t) => t.title)).toEqual(["pinned-and-due", "today-late-evening"]);
    expect(out.pinned.map((t) => t.title)).toEqual(["pinned"]);
    expect(out.done.map((t) => t.title)).toEqual(["done"]);
  });
});

describe("followUpsDue", () => {
  it("includes today and earlier, skips lost and future, oldest first", () => {
    const due = followUpsDue(
      [
        client({ name: "tomorrow", nextFollowUpAt: at("2026-12-17T18:30:00Z") }), // 00:30 18 Dec Dhaka
        client({ name: "tonight", nextFollowUpAt: at("2026-12-17T17:00:00Z") }),
        client({ name: "last week", nextFollowUpAt: at("2026-12-10T05:00:00Z") }),
        client({ name: "lost", stage: "lost", nextFollowUpAt: at("2026-12-10T05:00:00Z") }),
      ],
      NOW,
    );
    expect(due.map((c) => c.name)).toEqual(["last week", "tonight"]);
  });
});

describe("pipeline", () => {
  it("sums expected value per stage and currency, never converting", () => {
    const rows = pipeline([
      client({ stage: "opportunity", expectedMinor: "50000", expectedCurrency: "GBP" }),
      client({ stage: "opportunity", expectedMinor: "40000", expectedCurrency: "GBP" }),
      client({ stage: "opportunity", expectedMinor: "35000", expectedCurrency: "USD" }),
      client({ stage: "opportunity" }),
      client({ stage: "won", expectedMinor: "99999", expectedCurrency: "USD" }),
    ]);
    const opp = rows.find((r) => r.stage === "opportunity")!;
    expect(opp.count).toBe(4);
    expect(opp.totals).toEqual([
      { currency: "GBP", minor: "90000" },
      { currency: "USD", minor: "35000" },
    ]);
    expect(rows.map((r) => r.stage)).toEqual(["new_lead", "opportunity", "proposal_sent"]);
  });
});

describe("search text", () => {
  it("treats % and _ in the query literally", () => {
    expect(likePattern("50%_off")).toBe("%50\\%\\_off%");
    expect(prefixPattern("a\\b")).toBe("a\\\\b%");
  });
  it("cuts a snippet around the match", () => {
    const body = `${"x ".repeat(60)}Meta CAPI with lead quality events ${"y ".repeat(60)}`;
    const s = snippet(body, "capi", 40);
    expect(s).toContain("CAPI");
    expect(s.startsWith("…")).toBe(true);
    expect(s.endsWith("…")).toBe(true);
  });
});
