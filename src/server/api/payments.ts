import "server-only";
import { apiMoney, parseApiDay } from "@/lib/api-format";
import { minorToInput, parseToMinor } from "@/lib/money";
import { todayKey } from "@/lib/time";
import { paymentInput, type PaymentInput } from "@/lib/validation/money";
import { apiPaymentCreate } from "@/lib/validation/api";
import { listPayments, savePayment, type PaymentRow } from "../payments";
import { defaultFees, paymentDefaults } from "../payment-defaults";
import { softDelete } from "../trash";
import { ApiError, check, notFound, type ApiContext } from "./http";
import { dayQuery, listPage, uuidParam, uuidQuery } from "./list";

export function paymentOut(p: PaymentRow) {
  return {
    id: p.id,
    receivedOn: p.receivedOn,
    clientId: p.clientId,
    clientName: p.clientName,
    projectId: p.projectId,
    projectTitle: p.projectTitle,
    invoiceId: p.invoiceId,
    invoiceNumber: p.invoiceNumber,
    gross: apiMoney(p.gross, p.currency),
    platformFee: apiMoney(p.platformFee, p.currency),
    withdrawalFee: apiMoney(p.withdrawalFee, p.currency),
    net: apiMoney(p.net, p.currency),
    platformFeeProfile: p.platformFeeName,
    withdrawalFeeProfile: p.withdrawalFeeName,
    rateToBdt: p.rateToBdt,
    rateManual: p.rateManual,
    grossBdt: apiMoney(p.grossBdt, "BDT"),
    netBdt: apiMoney(p.netBdt, "BDT"),
    netReporting: apiMoney(p.netReporting, p.reportingCurrency),
    method: p.method,
    note: p.note,
  };
}

async function one(ownerId: string, id: string) {
  return (await listPayments(ownerId)).find((p) => p.id === id) ?? null;
}

export async function listPaymentsApi(ctx: ApiContext) {
  const rows = await listPayments(ctx.ownerId, {
    clientId: uuidQuery(ctx, "clientId"),
    from: dayQuery(ctx, "from"),
    to: dayQuery(ctx, "to"),
  });
  const projectId = uuidQuery(ctx, "projectId");
  const invoiceId = uuidQuery(ctx, "invoiceId");
  return listPage(
    ctx,
    rows.filter(
      (p) => (!projectId || p.projectId === projectId) && (!invoiceId || p.invoiceId === invoiceId),
    ),
    paymentOut,
  );
}

export async function getPaymentApi(ctx: ApiContext) {
  const row = await one(ctx.ownerId, uuidParam(ctx, "id"));
  if (!row) throw notFound();
  return paymentOut(row);
}

export async function createPaymentApi(ctx: ApiContext) {
  const v = check(apiPaymentCreate, ctx.body);
  const d = await paymentDefaults(ctx.ownerId, v);
  const clientId = v.clientId ?? d.clientId;
  if (!clientId)
    throw new ApiError(422, "invalid", "Some fields are not valid", {
      clientId: "Give clientId, or an invoiceId or projectId to take it from",
    });
  const currency = v.currency ?? d.currency;
  if (!currency)
    throw new ApiError(422, "invalid", "Some fields are not valid", {
      currency: "Give the currency (USD, GBP, EUR or BDT)",
    });
  if (v.receivedOn && !parseApiDay(v.receivedOn))
    throw new ApiError(422, "invalid", "Some fields are not valid", {
      receivedOn: "Use YYYY-MM-DD",
    });

  const platform = v.platformFeeProfileId
    ? d.fees.find((f) => f.id === v.platformFeeProfileId && f.kind === "platform")
    : v.platformFeeProfileId === null
      ? undefined
      : d.platform;
  const withdrawal = v.withdrawalFeeProfileId
    ? d.fees.find((f) => f.id === v.withdrawalFeeProfileId && f.kind === "withdrawal")
    : v.withdrawalFeeProfileId === null
      ? undefined
      : d.withdrawal;
  if (v.platformFeeProfileId && !platform)
    throw new ApiError(422, "invalid", "Unknown fee profile", {
      platformFeeProfileId: "Not a platform fee profile",
    });
  if (v.withdrawalFeeProfileId && !withdrawal)
    throw new ApiError(422, "invalid", "Unknown fee profile", {
      withdrawalFeeProfileId: "Not a withdrawal fee profile",
    });

  // Fees from the profiles unless given (the amount must parse first; the form schema says why not).
  let fees = { platformFee: "", withdrawalFee: "" };
  try {
    const gross = parseToMinor(v.gross, currency);
    const suggested = defaultFees(gross, platform, withdrawal);
    fees = {
      platformFee: v.platformFee ?? minorToInput(suggested.platformFee, currency),
      withdrawalFee: v.withdrawalFee ?? minorToInput(suggested.withdrawalFee, currency),
    };
  } catch {
    fees = { platformFee: v.platformFee ?? "", withdrawalFee: v.withdrawalFee ?? "" };
  }

  const input: PaymentInput = {
    clientId,
    projectId: d.projectId ?? "",
    invoiceId: v.invoiceId ?? "",
    receivedOn: v.receivedOn ?? todayKey(),
    currency,
    gross: v.gross,
    platformFeeId: platform?.id ?? "",
    withdrawalFeeId: withdrawal?.id ?? "",
    ...fees,
    rateToBdt: v.rateToBdt ?? "",
    rateToReporting: v.rateToReporting ?? "",
    rateManual: v.rateToBdt !== undefined,
    method: v.method ?? withdrawal?.name ?? "",
    note: v.note ?? "",
  };
  const id = await savePayment(ctx.ownerId, check(paymentInput, input));
  return { status: 201, data: paymentOut((await one(ctx.ownerId, id))!) };
}

export async function deletePaymentApi(ctx: ApiContext) {
  const id = uuidParam(ctx, "id");
  if (!(await one(ctx.ownerId, id))) throw notFound();
  await softDelete(ctx.ownerId, "payment", id);
  return { id, deleted: true, inTrash: true };
}
