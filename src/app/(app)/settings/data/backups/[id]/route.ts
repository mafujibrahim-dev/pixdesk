import { requireOwner } from "@/lib/auth/session";
import { backupFile } from "@/server/backup";

export const runtime = "nodejs";

/** GET /settings/data/backups/:id: one stored daily backup (gzipped JSON). Owner only. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const file = await backupFile(owner.id, id);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": "application/gzip",
      "Content-Disposition": `attachment; filename="pixdesk-${file.name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
