import { divRound, Money, formatMoney } from "@/lib/money";
import type { Settings } from "./contracts";

export const rupees = (whole: number) => BigInt(whole) * 100n;
export const cash = (n: bigint) => formatMoney(Money.fromMinor(n));
// Round once for presentation only, preserving exact paise in all calculations.
export const projectionLabel = (minor: bigint) =>
  formatMoney(Money.fromMinor(divRound(minor, 100n) * 100n), { minorUnits: "whenNonZero" });
const positive = (n: bigint) => (n > 0n ? n : 0n);
const interest = (balance: bigint, annual: number) => divRound(balance * BigInt(annual), 1200n);

export function payoff(principal: bigint, payment: bigint, rate: number) {
  if (principal < 0n || payment < 0n || rate < 0) throw Error("Invalid loan inputs");
  let balance = principal,
    total = 0n,
    months = 0;
  while (balance > 0n && months < 600) {
    const charge = interest(balance, rate);
    if (payment <= charge) return null;
    total += charge;
    balance = positive(balance + charge - payment);
    months++;
  }
  return balance ? null : { months, interest: total };
}
export function project(initial: bigint, contribution: bigint, months: number, annual: number) {
  if (!Number.isInteger(months) || months < 0 || months > 1200 || annual < 0)
    throw Error("Invalid horizon");
  let balance = initial;
  for (let m = 0; m < months; m++) balance += interest(balance, annual) + contribution;
  return balance;
}

// Annual inflation step. First withdrawal at retirement, then one per month.
// Work backwards to find the opening balance for this finite drawdown.
export function corpus(s: Settings) {
  let monthly = rupees(s.expenses);
  const needs: bigint[] = [];
  for (let y = 0; y < s.years + s.retirementYears; y++) {
    if (y >= s.years) needs.push(monthly);
    monthly += divRound(monthly * BigInt(s.inflation), 100n);
  }
  let balance = 0n;
  for (const need of needs.reverse()) {
    for (let m = 0; m < 12; m++)
      balance = need + divRound(balance * 1200n, 1200n + BigInt(s.returnRate));
  }
  return balance;
}
export type Inputs = {
  emergency: string | null;
  loan: string | null;
  emi: string | null;
  retirement: string;
};
export function calculate(s: Settings, i: Inputs) {
  const required = rupees(s.expenses) * BigInt(s.months);
  const gap = i.emergency === null ? null : positive(required - BigInt(i.emergency));
  const baseline =
    i.loan !== null && i.emi !== null ? payoff(BigInt(i.loan), BigInt(i.emi), s.loanRate) : null;
  const accelerated =
    i.loan !== null && i.emi !== null
      ? payoff(BigInt(i.loan), BigInt(i.emi) + rupees(s.extra), s.loanRate)
      : null;
  const target = corpus(s);
  let balance = BigInt(i.retirement);
  const series = [];
  for (let year = 1; year <= s.years; year++) {
    balance = project(balance, rupees(s.sip), 12, s.returnRate);
    series.push({ year, amount: cash(balance), minor: String(balance) });
  }
  return {
    required: cash(required),
    projected: {
      needed: projectionLabel(target),
      future: projectionLabel(balance),
      shortfall: projectionLabel(positive(target - balance)),
      contributions: projectionLabel(rupees(s.sip) * BigInt(s.years * 12)),
    },
    emergencyGap: gap === null ? null : cash(gap),
    needed: cash(target),
    future: cash(balance),
    shortfall: cash(positive(target - balance)),
    contributions: cash(rupees(s.sip) * BigInt(s.years * 12)),
    series,
    months: accelerated?.months ?? null,
    interest: accelerated ? cash(accelerated.interest) : null,
    saved: baseline && accelerated ? cash(baseline.interest - accelerated.interest) : null,
  };
}
