import { handleCron } from "@/server/scheduler";

/** Runs the background jobs once. Auth: CRON_SECRET (see handleCron). */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (req: Request) => handleCron(req);
export const GET = (req: Request) => handleCron(req);
