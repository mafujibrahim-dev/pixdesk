"use server";

import { z } from "zod";
import { CURRENCIES } from "@/lib/money";
import {
  businessInput,
  feeProfileInput,
  invoiceInput,
  invoiceStatusInput,
  paymentInput,
  paymentProfileInput,
  toggleInput,
  type BusinessInput,
  type FeeProfileInput,
  type InvoiceInput,
  type PaymentInput,
  type PaymentProfileInput,
} from "@/lib/validation/money";
import { action } from "../core";
import { ratesFor } from "../fx";
import { copyInvoice, saveInvoice, setInvoiceStatus } from "../invoices";
import { savePayment } from "../payments";
import {
  saveBusiness,
  saveFeeProfile,
  savePaymentProfile,
  setFeeActive,
  setPaymentProfileActive,
} from "../money-settings";

export async function saveFeeProfileAction(input: FeeProfileInput) {
  return action(feeProfileInput, input, (v, ownerId) => saveFeeProfile(ownerId, v));
}

export async function setFeeActiveAction(input: z.input<typeof toggleInput>) {
  return action(toggleInput, input, (v, ownerId) => setFeeActive(ownerId, v.id, v.active));
}

export async function savePaymentProfileAction(input: PaymentProfileInput) {
  return action(paymentProfileInput, input, (v, ownerId) => savePaymentProfile(ownerId, v));
}

export async function setPaymentProfileActiveAction(input: z.input<typeof toggleInput>) {
  return action(toggleInput, input, (v, ownerId) =>
    setPaymentProfileActive(ownerId, v.id, v.active),
  );
}

export async function saveBusinessAction(input: BusinessInput) {
  return action(businessInput, input, (v, ownerId) => saveBusiness(ownerId, v));
}

const ratesInput = z.object({ day: z.iso.date(), currency: z.enum(CURRENCIES) });

/** Rates for a money form: to BDT and to the reporting currency on `day`. Read-only. */
export async function ratesAction(input: z.input<typeof ratesInput>) {
  return action(ratesInput, input, (v, ownerId) => ratesFor(ownerId, v.day, v.currency), {
    revalidate: false,
  });
}

export async function savePaymentAction(input: PaymentInput) {
  return action(paymentInput, input, (v, ownerId) => savePayment(ownerId, v));
}

export async function saveInvoiceAction(input: InvoiceInput) {
  return action(invoiceInput, input, (v, ownerId) => saveInvoice(ownerId, v));
}

export async function setInvoiceStatusAction(input: z.input<typeof invoiceStatusInput>) {
  return action(invoiceStatusInput, input, (v, ownerId) => setInvoiceStatus(ownerId, v.id, v.to));
}

const idInput = z.object({ id: z.uuid() });

export async function copyInvoiceAction(input: z.input<typeof idInput>) {
  return action(idInput, input, (v, ownerId) => copyInvoice(ownerId, v.id));
}
