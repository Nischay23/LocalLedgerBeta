import { CURRENCY_SYMBOL, GROUPING, MINOR_UNIT_EXPONENT } from "./currency";
import type { Money } from "./money";

/** Groups a string of digits Indian-style: 1234567 -> 12,34,567. */
export function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const groups: string[] = [];
  for (let end = rest.length; end > 0; end -= 2) {
    groups.unshift(rest.slice(Math.max(0, end - 2), end));
  }
  return `${groups.join(",")},${lastThree}`;
}

/** Groups a string of digits in thousands: 1234567 -> 1,234,567. */
export function groupWestern(digits: string): string {
  const groups: string[] = [];
  for (let end = digits.length; end > 0; end -= 3) {
    groups.unshift(digits.slice(Math.max(0, end - 3), end));
  }
  return groups.join(",");
}

export interface FormatMoneyOptions {
  /** Show the currency symbol. Default true. */
  symbol?: boolean;
  /** "always" shows the minor units (INR 1,000.00); "whenNonZero" hides a zero minor part. */
  minorUnits?: "always" | "whenNonZero";
  /** "auto" prefixes only negatives; "always" also prefixes positives with +. */
  sign?: "auto" | "always";
}

/**
 * Formats money for display only (ADR-0008: formatting happens at the edge, never in storage).
 * Uses exact bigint arithmetic - no floating point. Full values are the default; abbreviations
 * are intentionally not provided here (doc 09: only as supplementary labels).
 */
export function formatMoney(money: Money, options: FormatMoneyOptions = {}): string {
  const { symbol = true, minorUnits = "always", sign = "auto" } = options;
  const exponent = MINOR_UNIT_EXPONENT[money.currency];
  const scale = 10n ** BigInt(exponent);

  const minor = money.amountMinor;
  const negative = minor < 0n;
  const magnitude = negative ? -minor : minor;
  const major = (magnitude / scale).toString();
  const fraction = (magnitude % scale).toString().padStart(exponent, "0");

  const grouped = GROUPING[money.currency] === "indian" ? groupIndian(major) : groupWestern(major);
  const showFraction = minorUnits === "always" || magnitude % scale !== 0n;
  const body = showFraction ? `${grouped}.${fraction}` : grouped;

  const prefix = negative ? "-" : sign === "always" && magnitude !== 0n ? "+" : "";
  return `${prefix}${symbol ? CURRENCY_SYMBOL[money.currency] : ""}${body}`;
}
