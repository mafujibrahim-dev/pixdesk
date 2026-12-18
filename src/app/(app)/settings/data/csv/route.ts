import { requireOwner } from "@/lib/auth/session";
import { todayKey } from "@/lib/time";
import { buildCsvZip } from "@/server/backup";

export const runtime = "nodejs";

/** GET /settings/data/csv: every table as CSV, zipped. Owner only. */
export async function GET() {
  const owner = await requireOwner();
  const zip = await buildCsvZip(owner.id);
  return new Response(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="pixdesk-export-${todayKey()}.zip"`,
      "Cache-Control": "private, no-store",
    },
  });
}
