import { handleLeadHook } from "@/server/inbox";

/** Lead inbox: website forms, Calendly and n8n post new leads here. Auth: the secret link. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string }> };
const handle = async (req: Request, { params }: Ctx) => handleLeadHook(req, (await params).token);

export { handle as POST, handle as OPTIONS, handle as GET };
