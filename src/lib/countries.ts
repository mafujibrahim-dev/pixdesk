import ct from "countries-and-timezones";
import { getCountries, getCountryCallingCode, type CountryCode } from "libphonenumber-js/min";

export type Country = { code: string; name: string; dial: string };

/** Countries with a phone calling code, sorted by name. */
export const COUNTRIES: Country[] = getCountries()
  .map((code) => ({
    code,
    name: ct.getCountry(code)?.name ?? code,
    dial: `+${getCountryCallingCode(code)}`,
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

const byCode = new Map(COUNTRIES.map((c) => [c.code, c]));

export function countryName(code: string | null | undefined): string {
  if (!code) return "";
  return byCode.get(code)?.name ?? code;
}

export function isCountryCode(code: string): code is CountryCode {
  return byCode.has(code);
}

/** Timezones used in a country, the main one first. */
export function countryTimezones(code: string | null | undefined): string[] {
  if (!code) return [];
  const zones: string[] = ct.getCountry(code)?.timezones ?? [];
  const main = MAIN_TIMEZONE[code];
  return main && zones.includes(main) ? [main, ...zones.filter((z) => z !== main)] : zones;
}

/** Main business timezone for countries that span several (the list is alphabetical otherwise). */
const MAIN_TIMEZONE: Record<string, string> = {
  US: "America/New_York",
  CA: "America/Toronto",
  AU: "Australia/Sydney",
  BR: "America/Sao_Paulo",
  MX: "America/Mexico_City",
  RU: "Europe/Moscow",
  ID: "Asia/Jakarta",
  KZ: "Asia/Almaty",
  AR: "America/Argentina/Buenos_Aires",
  CL: "America/Santiago",
  NZ: "Pacific/Auckland",
  ES: "Europe/Madrid",
  PT: "Europe/Lisbon",
  DE: "Europe/Berlin",
  CN: "Asia/Shanghai",
  MY: "Asia/Kuala_Lumpur",
  UA: "Europe/Kyiv",
  CD: "Africa/Kinshasa",
  MN: "Asia/Ulaanbaatar",
  EC: "America/Guayaquil",
  FM: "Pacific/Pohnpei",
  KI: "Pacific/Tarawa",
  PF: "Pacific/Tahiti",
  GL: "America/Nuuk",
};

/** Sensible default timezone for a new client in `code`. */
export function defaultTimezone(code: string | null | undefined): string | null {
  if (!code) return null;
  return MAIN_TIMEZONE[code] ?? countryTimezones(code)[0] ?? null;
}

/** "Europe/London" → "London". */
export function cityOf(tz: string): string {
  return (tz.split("/").pop() ?? tz).replace(/_/g, " ");
}

/** Regional-indicator flag emoji for an ISO country code. */
export function flag(code: string | null | undefined): string {
  if (!code || code.length !== 2) return "";
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}
