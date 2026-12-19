import { apiOpenApi } from "@/lib/api-openapi";
import { publicEnv as env } from "@/lib/env";
import { handleApi } from "@/server/api/router";

/**
 * The REST API. Auth: every endpoint checks the API key itself (handleApi), because the
 * middleware lets /api/* through without a session. The OpenAPI description is public: it
 * describes the endpoints and holds no data.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ path?: string[] }> };

async function handle(req: Request, { params }: Ctx) {
  const path = `/${((await params).path ?? []).join("/")}`;
  if (req.method === "GET" && path === "/openapi.json") {
    return Response.json(apiOpenApi(env.NEXT_PUBLIC_APP_URL));
  }
  return handleApi(req, path);
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE, handle as PUT };
