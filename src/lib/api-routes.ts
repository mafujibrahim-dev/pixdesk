import type { ApiMode, ApiResource } from "./api-scopes";

/**
 * Every REST API endpoint, under /api/v1. The server router (src/server/api/router.ts) gives each
 * one a handler, and Settings → API lists them as documentation. A unit test checks both agree.
 */
export type ApiRoute = {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  /** null: any valid key may call it. */
  scope: { resource: ApiResource; mode: ApiMode } | null;
  summary: string;
  /** Example body for POST/PATCH, shown in the docs and the OpenAPI file. */
  example?: Record<string, unknown>;
};

const crud = (
  resource: ApiResource,
  noun: string,
  opts: {
    update?: boolean;
    filters: string;
    example: Record<string, unknown>;
    patch?: Record<string, unknown>;
  },
): ApiRoute[] => [
  {
    method: "GET",
    path: `/${resource}`,
    scope: { resource, mode: "read" },
    summary: `List ${noun}s. Filters: ${opts.filters}; limit, cursor.`,
  },
  {
    method: "POST",
    path: `/${resource}`,
    scope: { resource, mode: "write" },
    summary: `Create a ${noun}.`,
    example: opts.example,
  },
  {
    method: "GET",
    path: `/${resource}/:id`,
    scope: { resource, mode: "read" },
    summary: `Get one ${noun}.`,
  },
  ...(opts.update === false
    ? []
    : [
        {
          method: "PATCH" as const,
          path: `/${resource}/:id`,
          scope: { resource, mode: "write" as const },
          summary: `Change a ${noun}: send only the fields to change (null clears one).`,
          example: opts.patch,
        },
      ]),
  {
    method: "DELETE",
    path: `/${resource}/:id`,
    scope: { resource, mode: "write" },
    summary: `Move a ${noun} to Trash (30 days).`,
  },
];

export const API_ROUTES: ApiRoute[] = [
  {
    method: "GET",
    path: "/me",
    scope: null,
    summary: "The key's name and scopes (to test a connection).",
  },
  ...crud("clients", "client", {
    filters: "stage, q (name, company, email or phone), tag",
    example: {
      name: "Jane Cooper",
      company: "Cooper Candles",
      email: "jane@coopercandles.co.uk",
      country: "GB",
      leadSource: "Website",
      stage: "new_lead",
      nextFollowUpAt: "2026-12-21",
      tags: ["shopify"],
    },
    patch: { stage: "proposal_sent", expectedValue: { amount: "900.00", currency: "GBP" } },
  }),
  ...crud("projects", "project", {
    filters: "clientId, status (name), open (true/false)",
    example: {
      clientId: "<client id>",
      title: "GA4 + GTM setup",
      pricingType: "fixed",
      currency: "USD",
      value: "450.00",
      deadline: "2027-01-10",
      sourcePlatform: "Upwork",
    },
    patch: { status: "In progress" },
  }),
  ...crud("tasks", "task", {
    filters: "projectId, clientId, status, personal (true), dueFrom, dueTo (YYYY-MM-DD)",
    example: {
      title: "Send thank-you message",
      projectId: "<project id>",
      dueAt: "2026-12-20",
      priority: "high",
    },
    patch: { status: "done" },
  }),
  ...crud("payments", "payment", {
    update: false,
    filters: "clientId, projectId, invoiceId, from, to (YYYY-MM-DD)",
    example: { invoiceId: "<invoice id>", gross: "500.00", receivedOn: "2026-12-19" },
  }),
  {
    method: "GET",
    path: "/invoices",
    scope: { resource: "invoices", mode: "read" },
    summary:
      "List invoices. Filters: clientId, status (draft, sent, partially_paid, paid, void, overdue); limit, cursor.",
  },
  {
    method: "POST",
    path: "/invoices",
    scope: { resource: "invoices", mode: "write" },
    summary: "Create a draft invoice.",
    example: {
      clientId: "<client id>",
      currency: "USD",
      items: [{ description: "Tracking audit", qty: "1", unitPrice: "400.00" }],
    },
  },
  {
    method: "GET",
    path: "/invoices/:id",
    scope: { resource: "invoices", mode: "read" },
    summary: "Get one invoice with its lines and payments.",
  },
  {
    method: "POST",
    path: "/invoices/:id/send",
    scope: { resource: "invoices", mode: "write" },
    summary: "Mark a draft as sent.",
  },
  {
    method: "POST",
    path: "/invoices/:id/void",
    scope: { resource: "invoices", mode: "write" },
    summary: "Void an invoice (only without payments).",
  },
  {
    method: "GET",
    path: "/invoices/:id/pdf",
    scope: { resource: "invoices", mode: "read" },
    summary: "The invoice as a PDF file.",
  },
];

/** "/tasks/:id" matches "/tasks/abc" with { id: "abc" }. */
export function matchRoute(
  routes: readonly ApiRoute[],
  method: string,
  path: string,
): { route: ApiRoute; params: Record<string, string> } | { allowed: string[] } | null {
  const parts = path.split("/").filter(Boolean);
  const allowed: string[] = [];
  for (const route of routes) {
    const pattern = route.path.split("/").filter(Boolean);
    if (pattern.length !== parts.length) continue;
    const params: Record<string, string> = {};
    const ok = pattern.every((seg, i) => {
      if (seg.startsWith(":")) {
        params[seg.slice(1)] = decodeURIComponent(parts[i]!);
        return true;
      }
      return seg === parts[i];
    });
    if (!ok) continue;
    if (route.method === method) return { route, params };
    allowed.push(route.method);
  }
  return allowed.length ? { allowed } : null;
}

export const routeKey = (r: Pick<ApiRoute, "method" | "path">) => `${r.method} ${r.path}`;
