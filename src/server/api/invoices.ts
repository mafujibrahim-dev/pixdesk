import "server-only";
import { apiInstant, apiMoney, parseApiDay } from "@/lib/api-format";
import { addDays } from "@/lib/date-range";
import { formatPercentBp } from "@/lib/fx";
import { formatQty, isOverdue } from "@/lib/invoice";
import { todayKey } from "@/lib/time";
import { invoiceInput, type InvoiceInput } from "@/lib/validation/money";
import { apiInvoiceCreate } from "@/lib/validation/api";
import { renderInvoicePdf } from "../invoice-pdf";
import {
  getInvoice,
  listInvoices,
  saveInvoice,
  setInvoiceStatus,
  type InvoiceDetail,
  type InvoiceRow,
  type InvoiceStatus,
} from "../invoices";
import { getBusiness } from "../money-settings";
import { ApiError, check, notFound, type ApiContext } from "./http";
import { listPage, uuidParam, uuidQuery } from "./list";

function due(total: string, paid: string) {
  const left = BigInt(total) - BigInt(paid);
  return left > 0n ? left : 0n;
}

export function invoiceSummaryOut(x: InvoiceRow, today = todayKey()) {
  return {
    id: x.id,
    number: x.number,
    status: x.status,
    overdue: isOverdue(x.status, x.dueDate, today),
    clientId: x.clientId,
    clientName: x.clientName,
    issueDate: x.issueDate,
    dueDate: x.dueDate,
    total: apiMoney(x.total, x.currency),
    paid: apiMoney(x.paid, x.currency),
    due: apiMoney(due(x.total, x.paid), x.currency),
    totalBdt: apiMoney(x.totalBdt, "BDT"),
  };
}

export function invoiceOut(x: InvoiceDetail, origin: string) {
  return {
    id: x.id,
    number: x.number,
    status: x.status,
    overdue: isOverdue(x.status, x.dueDate, todayKey()),
    clientId: x.client.id,
    clientName: x.client.name,
    issueDate: x.issueDate,
    dueDate: x.dueDate,
    currency: x.currency,
    items: x.items.map((i) => ({
      id: i.id,
      description: i.description,
      qty: formatQty(i.qtyMilli),
      unitPrice: apiMoney(i.unit, x.currency),
      amount: apiMoney(i.amount, x.currency),
      projectId: i.projectId,
      projectTitle: i.projectTitle,
    })),
    subtotal: apiMoney(x.subtotal, x.currency),
    taxLabel: x.taxLabel,
    taxPercent: formatPercentBp(x.taxBp),
    tax: apiMoney(x.tax, x.currency),
    total: apiMoney(x.total, x.currency),
    paid: apiMoney(x.paid, x.currency),
    due: apiMoney(due(x.total, x.paid), x.currency),
    totalBdt: apiMoney(x.totalBdt, "BDT"),
    rateToBdt: x.rateToBdt,
    paymentProfile: x.paymentProfile?.name ?? null,
    notes: x.notes,
    sentAt: apiInstant(x.sentAt),
    payments: x.payments.map((p) => ({
      id: p.id,
      receivedOn: p.receivedOn,
      gross: apiMoney(p.gross, x.currency),
      netBdt: apiMoney(p.netBdt, "BDT"),
    })),
    pdfUrl: `${origin}/api/v1/invoices/${x.id}/pdf`,
  };
}

const STATUSES: readonly string[] = ["draft", "sent", "partially_paid", "paid", "void"];

export async function listInvoicesApi(ctx: ApiContext) {
  const status = ctx.query.get("status");
  if (status && status !== "overdue" && !STATUSES.includes(status))
    throw new ApiError(422, "invalid", "Unknown status", {
      status: `One of: ${[...STATUSES, "overdue"].join(", ")}`,
    });
  const today = todayKey();
  const rows = (await listInvoices(ctx.ownerId, { clientId: uuidQuery(ctx, "clientId") })).filter(
    (x) =>
      !status ||
      (status === "overdue" ? isOverdue(x.status, x.dueDate, today) : x.status === status),
  );
  return listPage(ctx, rows, (x) => invoiceSummaryOut(x, today));
}

async function detail(ctx: ApiContext, id: string) {
  const inv = await getInvoice(ctx.ownerId, id);
  if (!inv) throw notFound();
  return inv;
}

export async function getInvoiceApi(ctx: ApiContext) {
  return invoiceOut(await detail(ctx, uuidParam(ctx, "id")), ctx.origin);
}

export async function createInvoiceApi(ctx: ApiContext) {
  const v = check(apiInvoiceCreate, ctx.body);
  const business = await getBusiness(ctx.ownerId);
  for (const k of ["issueDate", "dueDate"] as const) {
    if (v[k] && !parseApiDay(v[k]))
      throw new ApiError(422, "invalid", "Some fields are not valid", { [k]: "Use YYYY-MM-DD" });
  }
  const issueDate = v.issueDate ?? todayKey();
  const input: InvoiceInput = {
    clientId: v.clientId,
    currency: v.currency,
    issueDate,
    dueDate: v.dueDate ?? addDays(issueDate, business.invoiceDueDays),
    taxLabel: v.taxLabel ?? "",
    taxPercent: v.taxPercent ?? "0",
    paymentProfileId:
      v.paymentProfileId === undefined
        ? business.defaultPaymentProfileId
        : (v.paymentProfileId ?? ""),
    notes: v.notes ?? "",
    items: v.items.map((i) => ({
      id: "",
      projectId: i.projectId ?? "",
      description: i.description,
      qty: i.qty ?? "1",
      unit: i.unitPrice,
    })),
  };
  const form = check(invoiceInput, input, {});
  const id = await saveInvoice(ctx.ownerId, form);
  return { status: 201, data: invoiceOut(await detail(ctx, id), ctx.origin) };
}

async function changeStatus(ctx: ApiContext, to: "sent" | "void") {
  const id = uuidParam(ctx, "id");
  await detail(ctx, id);
  await setInvoiceStatus(ctx.ownerId, id, to);
  return invoiceOut(await detail(ctx, id), ctx.origin);
}

export const sendInvoiceApi = (ctx: ApiContext) => changeStatus(ctx, "sent");
export const voidInvoiceApi = (ctx: ApiContext) => changeStatus(ctx, "void");

export async function invoicePdfApi(ctx: ApiContext) {
  const inv = await detail(ctx, uuidParam(ctx, "id"));
  const pdf = await renderInvoicePdf(inv);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${inv.number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}

export type { InvoiceStatus };
