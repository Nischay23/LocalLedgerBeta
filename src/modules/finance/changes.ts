import { ageInDays, parseInstant } from "@/lib/dates";
import { Money } from "@/lib/money";
import { previousValuedSnapshot, snapshotsOf, type FinanceContext } from "./context";

export interface RecentChange {
  accountId: string;
  name: string;
  side: "asset" | "liability";
  from: Money;
  to: Money;
  /** to - from */
  delta: Money;
  /** Effect on net worth: the delta for assets, the negated delta for liabilities. */
  netWorthEffect: Money;
  observedAt: string;
  previousObservedAt: string;
  sourceLabel: string;
}

/**
 * What changed: for each account, the difference between its latest valued snapshot and the one
 * before it, when the latest observation is recent. Biggest net-worth effects first.
 */
export function recentChanges(
  ctx: FinanceContext,
  options: { limit?: number; withinDays?: number } = {},
): RecentChange[] {
  const { dataset, now } = ctx;
  const { limit = 5, withinDays = 30 } = options;
  const out: RecentChange[] = [];
  for (const account of dataset.accounts) {
    if (account.kind === "credit_card") continue;
    const latest = snapshotsOf(dataset, account.id).find((s) => s.value !== null);
    const previous = previousValuedSnapshot(dataset, account.id);
    if (!latest || !previous || latest.value === null || previous.value === null) continue;
    if (latest.id === previous.id) continue;
    if (ageInDays(latest.observedAt, now) > withinDays) continue;
    const delta = latest.value.subtract(previous.value);
    if (delta.isZero()) continue;
    const side = account.kind === "loan" ? "liability" : "asset";
    out.push({
      accountId: account.id,
      name: account.name,
      side,
      from: previous.value,
      to: latest.value,
      delta,
      netWorthEffect: side === "asset" ? delta : delta.negate(),
      observedAt: latest.observedAt,
      previousObservedAt: previous.observedAt,
      sourceLabel: latest.source.label,
    });
  }
  return out
    .sort((a, b) => {
      const d = b.netWorthEffect.abs().compare(a.netWorthEffect.abs());
      return d !== 0 ? d : parseInstant(b.observedAt) - parseInstant(a.observedAt);
    })
    .slice(0, Math.max(0, limit));
}
