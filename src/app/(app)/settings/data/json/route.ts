import { requireOwner } from "@/lib/auth/session";
import { todayKey } from "@/lib/time";
import { backupJson, buildBackup } from "@/server/backup";

export const runtime = "nodejs";

/** GET /settings/data/json: the full backup file. Owner only. */
export async function GET() {
  const owner = await requireOwner();
  const body = backupJson(await buildBackup(owner.id));
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="pixdesk-backup-${todayKey()}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
}
