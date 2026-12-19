import { handleTelegram } from "@/server/telegram";

/** Telegram's webhook (live server). Auth: Telegram's secret-token header. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (req: Request) => handleTelegram(req);
