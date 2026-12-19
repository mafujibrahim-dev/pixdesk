import { API_ROUTES } from "./api-routes";

/** A small OpenAPI 3.1 description of the REST API, built from the route table. */
export function apiOpenApi(appUrl: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const r of API_ROUTES) {
    const path = r.path.replace(/:(\w+)/g, "{$1}");
    const params = [...r.path.matchAll(/:(\w+)/g)].map((m) => ({
      name: m[1],
      in: "path",
      required: true,
      schema: { type: "string", format: "uuid" },
    }));
    paths[path] ??= {};
    paths[path]![r.method.toLowerCase()] = {
      summary: r.summary,
      ...(r.scope ? { description: `Scope: ${r.scope.resource}:${r.scope.mode}` } : {}),
      ...(params.length ? { parameters: params } : {}),
      ...(r.example
        ? {
            requestBody: {
              required: true,
              content: { "application/json": { schema: { type: "object" }, example: r.example } },
            },
          }
        : {}),
      responses: {
        "200": { description: "OK" },
        ...(r.method === "POST" && !r.path.endsWith("/send") && !r.path.endsWith("/void")
          ? { "201": { description: "Created" } }
          : {}),
        "401": { description: "Missing, unknown, revoked or expired key" },
        "403": { description: "The key lacks the scope" },
        "404": { description: "Not found" },
        "422": { description: "Invalid fields: { error: { code, message, fields } }" },
        "429": { description: "Rate limited (120 calls a minute per key)" },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "PixDesk API",
      version: "1",
      description:
        'Money is { "amount": "500.00", "currency": "USD" } (decimal text). Days are YYYY-MM-DD ' +
        "(Asia/Dhaka); instants are ISO 8601 UTC. Lists return { data, nextCursor, total }.",
    },
    servers: [{ url: `${appUrl.replace(/\/$/, "")}/api/v1` }],
    security: [{ apiKey: [] }],
    components: {
      securitySchemes: { apiKey: { type: "http", scheme: "bearer", description: "pdk_… key" } },
    },
    paths,
  };
}
