import { requireOwner } from "@/lib/auth/session";
import { getInvoice } from "@/server/invoices";
import { renderInvoicePdf } from "@/server/invoice-pdf";

export const runtime = "nodejs";

/** GET /invoices/:id/pdf: the invoice as a PDF download. Owner only. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const inv = await getInvoice(owner.id, id);
  if (!inv) return new Response("Not found", { status: 404 });
  const pdf = await renderInvoicePdf(inv);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${inv.number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
