import { getCountryCallingCode, parsePhoneNumberFromString } from "libphonenumber-js/min";
import { isCountryCode } from "./countries";

export type ParsedPhone = {
  /** E.164, e.g. +447700900123 */
  e164: string;
  /** Country the number belongs to, if it can be told from the number. */
  country: string | null;
  callingCode: string;
};

/**
 * Parses what the user typed. `pickedCountry` (from the picker) is used when the number has no
 * leading "+". Returns null if it isn't a phone number at all.
 */
export function parsePhone(input: string, pickedCountry?: string | null): ParsedPhone | null {
  const text = input.trim();
  if (!text) return null;
  const fallback = pickedCountry && isCountryCode(pickedCountry) ? pickedCountry : undefined;
  const parsed = parsePhoneNumberFromString(text, fallback);
  if (!parsed || parsed.nationalNumber.length < 4) return null;
  return {
    e164: parsed.number,
    // Unassigned or test numbers have no exact country; fall back to the code's main country
    // (+44 → GB). Shared codes like +1 are still compared by calling code, not country.
    country: parsed.country ?? parsed.getPossibleCountries()[0] ?? null,
    callingCode: parsed.countryCallingCode,
  };
}

/**
 * True when the phone clearly belongs to another country than the client's.
 * Numbers that share a calling code with the client's country (e.g. +1 for US/Canada) never warn.
 */
export function phoneCountryMismatch(phone: ParsedPhone, clientCountry: string | null | undefined) {
  if (!clientCountry || !isCountryCode(clientCountry)) return false;
  if (phone.country === clientCountry) return false;
  return phone.callingCode !== getCountryCallingCode(clientCountry);
}

/** Digits only, for wa.me links. */
export function whatsappLink(e164: string): string {
  return `https://wa.me/${e164.replace(/\D/g, "")}`;
}
