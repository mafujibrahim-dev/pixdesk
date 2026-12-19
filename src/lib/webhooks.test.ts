import { describe, expect, it } from "vitest";
import {
  eventForActivity,
  MAX_ATTEMPTS,
  newWebhookSecret,
  nextRetry,
  signature,
  signatureHeader,
  verifySignature,
  webhookUrlProblem,
} from "./webhooks";

describe("webhook events from activity rows", () => {
  it("maps the spec's events", () => {
    expect(eventForActivity({ entityType: "client", action: "created" })?.type).toBe(
      "client.created",
    );
    expect(
      eventForActivity({ entityType: "client", action: "stage_changed", before: "new_lead" }),
    ).toEqual({ type: "client.stage_changed", previous: { stage: "new_lead" } });
    expect(eventForActivity({ entityType: "project", action: "status_changed" })?.type).toBe(
      "project.status_changed",
    );
    expect(eventForActivity({ entityType: "task", action: "completed" })?.type).toBe(
      "task.completed",
    );
    expect(eventForActivity({ entityType: "payment", action: "created" })?.type).toBe(
      "payment.received",
    );
  });

  it("sends invoice.sent only for draft → sent, and invoice.paid on reaching paid", () => {
    const inv = (before: string, after: string) =>
      eventForActivity({ entityType: "invoice", action: "status_changed", before, after })?.type;
    expect(inv("draft", "sent")).toBe("invoice.sent");
    expect(inv("partially_paid", "sent")).toBeUndefined(); // a payment was deleted
    expect(inv("sent", "paid")).toBe("invoice.paid");
    expect(inv("partially_paid", "paid")).toBe("invoice.paid");
    expect(inv("paid", "partially_paid")).toBeUndefined();
  });

  it("ignores everything else", () => {
    expect(eventForActivity({ entityType: "task", action: "created" })).toBeNull();
    expect(eventForActivity({ entityType: "payment", action: "updated" })).toBeNull();
    expect(eventForActivity({ entityType: "client", action: "deleted" })).toBeNull();
  });
});

describe("webhook signatures", () => {
  // A fixed vector, also printed in the README so a receiver can check its own code.
  it("matches the documented test vector", () => {
    expect(signature("whsec_test", 1766000000, '{"id":"evt"}')).toBe(
      "da6897ec4538c0898757bbe72c27d0564d69a775605fcd7eabe81a34ea895dbf",
    );
  });

  it("verifies its own signatures within the time window", () => {
    const secret = newWebhookSecret();
    expect(secret).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
    const body = '{"type":"payment.received"}';
    const header = signatureHeader(secret, 1000, body);
    expect(verifySignature(header, body, secret, 1100)).toBe(true);
    expect(verifySignature(header, body, secret, 1301)).toBe(false); // too old
    expect(verifySignature(header, `${body} `, secret, 1100)).toBe(false); // body changed
    expect(verifySignature(header, body, "whsec_other", 1100)).toBe(false);
    expect(verifySignature("t=1000,v1=zz", body, secret, 1100)).toBe(false);
    expect(verifySignature(null, body, secret, 1100)).toBe(false);
  });
});

describe("webhook retries", () => {
  it("backs off 1 min, 5 min, 30 min, 2 h, 12 h, then stops", () => {
    const now = new Date("2026-12-19T00:00:00Z");
    const mins = [1, 2, 3, 4, 5].map((n) => (nextRetry(n, now)!.getTime() - now.getTime()) / 60000);
    expect(mins).toEqual([1, 5, 30, 120, 720]);
    expect(nextRetry(6, now)).toBeNull();
    expect(MAX_ATTEMPTS).toBe(6);
  });
});

describe("webhook URLs", () => {
  it("wants https, except localhost while developing", () => {
    expect(webhookUrlProblem("https://n8n.example.com/webhook/x", true)).toBeNull();
    expect(webhookUrlProblem("http://n8n.example.com/webhook/x", true)).toBe("https");
    expect(webhookUrlProblem("http://localhost:5678/webhook/x", false)).toBeNull();
    expect(webhookUrlProblem("http://localhost:5678/webhook/x", true)).toBe("https");
    expect(webhookUrlProblem("https://user:pw@example.com", true)).toBe("credentials");
    expect(webhookUrlProblem("ftp://example.com", false)).toBe("https");
    expect(webhookUrlProblem("not a url", false)).toBe("not_url");
  });
});
