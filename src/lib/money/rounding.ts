import { MoneyError } from "./errors";

/**
 * Rounding policy (docs/06-FINANCIAL-ENGINE.md, ADR-0008):
 * - all money is integer minor units (paise for INR);
 * - a figure is rounded once, at the boundary where it is reported or stored;
 * - mode is round-half-up, applied to the magnitude so that results are sign-symmetric
 *   (a refund is the exact negative of the charge). Ties therefore round away from zero.
 *   Confirmed by the owner on 2026-11-29 (ADR-0008, docs/06). Rounding is applied only at the final
 *   conversion boundary; combine ratios into one exact ratio before rounding once.
 */
export const ROUNDING_MODE = "HALF_UP_MAGNITUDE" as const;

/** Integer division of numerator/denominator rounded half-up (ties away from zero). */
export function divRound(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new MoneyError("Division by zero");
  let n = numerator;
  let d = denominator;
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const negative = n < 0n;
  const magnitude = negative ? -n : n;
  let quotient = magnitude / d;
  const remainder = magnitude % d;
  if (remainder * 2n >= d) quotient += 1n;
  return negative ? -quotient : quotient;
}

/**
 * Largest-remainder allocation: splits `total` into parts proportional to `weights` so that
 * the parts sum exactly to `total`. Remainder ties go to the later index, which gives the
 * documented example 1,000.00 / 3 = 33,333 + 33,333 + 33,334 paise.
 * Works on the magnitude and re-applies the sign, so negative totals split symmetrically.
 */
export function allocateLargestRemainder(total: bigint, weights: readonly bigint[]): bigint[] {
  if (weights.length === 0) throw new MoneyError("Allocation needs at least one weight");
  let weightSum = 0n;
  for (const w of weights) {
    if (w <= 0n) throw new MoneyError("Allocation weights must be positive integers");
    weightSum += w;
  }
  const negative = total < 0n;
  const magnitude = negative ? -total : total;

  const parts: bigint[] = [];
  const remainders: { index: number; remainder: bigint }[] = [];
  let allocated = 0n;
  weights.forEach((w, index) => {
    const scaled = magnitude * w;
    const part = scaled / weightSum;
    parts.push(part);
    remainders.push({ index, remainder: scaled % weightSum });
    allocated += part;
  });

  let leftover = magnitude - allocated;
  remainders.sort((a, b) => {
    if (a.remainder !== b.remainder) return a.remainder > b.remainder ? -1 : 1;
    return b.index - a.index; // ties: later index first
  });
  for (const { index } of remainders) {
    if (leftover === 0n) break;
    parts[index] = (parts[index] ?? 0n) + 1n;
    leftover -= 1n;
  }
  return negative ? parts.map((p) => -p) : parts;
}
