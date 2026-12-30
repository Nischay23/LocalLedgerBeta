/**
 * Currencies supported in Phase 1. INR is the default; USD is reserved for foreign-currency
 * holdings such as STAFF_SHARES (always with a dated, sourced FX rate - ADR-0008).
 */
export const CURRENCIES = ["INR", "USD"] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

export const DEFAULT_CURRENCY: CurrencyCode = "INR";

/** Number of minor-unit decimal places (paise = 2). */
export const MINOR_UNIT_EXPONENT: Record<CurrencyCode, number> = { INR: 2, USD: 2 };

export const CURRENCY_SYMBOL: Record<CurrencyCode, string> = { INR: "\u20B9", USD: "$" };

/** INR uses lakh/crore grouping (1,23,456); others use thousands grouping. */
export const GROUPING: Record<CurrencyCode, "indian" | "western"> = {
  INR: "indian",
  USD: "western",
};

export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return typeof value === "string" && (CURRENCIES as readonly string[]).includes(value);
}
