"use server";

import { z } from "zod";
import { CURRENCIES } from "@/lib/money";
import {
  businessInput,
  feeProfileInput,
  paymentProfileInput,
  toggleInput,
  type BusinessInput,
  type FeeProfileInput,
  type PaymentProfileInput,
} from "@/lib/validation/money";
import { action } from "../core";
import { ratesFor } from "../fx";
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
