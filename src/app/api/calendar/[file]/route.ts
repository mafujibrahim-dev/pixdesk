import { calendarFeed } from "@/server/inbox";

/** The calendar feed (.ics) for Google Calendar's "From URL". Auth: the secret link. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ file: string }> };
const handle = async (req: Request, { params }: Ctx) => calendarFeed(req, (await params).file);

export { handle as GET, handle as HEAD };
