import { divRound } from "@/lib/money";
import { isDate } from "@/lib/dates";

export type Flow = { date: string; amount: bigint };
const scale = 10n ** 32n;
// Daily growth factor in fixed point. Compound to the last date instead of
// dividing by near-zero factors. exponents are exact whole calendar days.
function power(factor: bigint, days: number) {
  let result = scale;
  while (days > 0) {
    if (days % 2 === 1) result = divRound(result * factor, scale);
    days = Math.floor(days / 2);
    if (days) factor = divRound(factor * factor, scale);
  }
  return result;
}

// Annual money-weighted return, in basis points, actual/365.
// Conventional net flows only. Multiple sign changes can have several roots.
export function xirr(flows: Flow[]): bigint | null {
  const days = new Map<string, bigint>();
  for (const f of flows) {
    if (!isDate(f.date)) throw Error("Invalid cash flow date");
    days.set(f.date, (days.get(f.date) ?? 0n) + f.amount);
  }
  const rows = [...days].filter(([, v]) => v !== 0n).sort(([a], [b]) => a.localeCompare(b));
  if (rows.length < 2 || rows[0]![1] >= 0n || rows.at(-1)![1] <= 0n) return null;
  let positive = false;
  const last = Date.parse(rows.at(-1)![0]);
  const terms: { span: number; amount: bigint }[] = [];
  for (const [day, amount] of rows) {
    if (positive && amount < 0n) return null;
    positive = amount > 0n;
    const span = (last - Date.parse(day)) / 86400000;
    if (span > 36525) return null;
    terms.push({ span, amount });
  }
  function value(rate: bigint) {
    return terms.reduce((sum, t) => sum + t.amount * power(rate, t.span), 0n);
  }
  let low = (scale * 96n) / 100n,
    high = (scale * 103n) / 100n;
  if (value(low) < 0n || value(high) > 0n) return null;
  while (high - low > 1n) {
    const mid = (low + high) / 2n;
    if (value(mid) > 0n) low = mid;
    else high = mid;
  }
  const bp = divRound((power(high, 365) - scale) * 10000n, scale);
  return bp <= -10000n ? null : bp;
}
export function percent(bp: bigint | null) {
  if (bp === null) return null;
  const n = bp < 0n ? -bp : bp;
  return (bp < 0n ? "−" : "") + n / 100n + "." + String(n % 100n).padStart(2, "0") + "%";
}
