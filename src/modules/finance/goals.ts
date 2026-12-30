import { istDate, monthOf } from "@/lib/dates";
import { divRound, Money } from "@/lib/money";
import type { FinanceContext } from "./context";
import { evaluateFreshness, type FreshnessStatus } from "./freshness";
import type { Goal } from "./schema";

export type GoalStatus = "achieved" | "on_track" | "behind" | "no_date" | "past_due";

export interface GoalProgress {
  goal: Goal;
  /** Progress in basis points (10,000 = 100%), capped at 10,000. */
  progressBp: number;
  remaining: Money;
  /** Contribution months from the current month through the target month, inclusive. */
  monthsRemaining: number | null;
  /** Rounded up to the paise so the target is actually reached. */
  requiredMonthly: Money | null;
  status: GoalStatus;
  reviewFreshness: FreshnessStatus;
}

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

function monthIndex(month: string): number {
  const [y, m] = month.split("-");
  return Number(y) * 12 + Number(m) - 1;
}

/** "37.5%" from basis points. */
export function formatBasisPoints(bp: number): string {
  const whole = Math.trunc(bp / 100);
  const frac = bp % 100;
  return frac === 0 ? `${whole}%` : `${whole}.${String(frac).padStart(2, "0").replace(/0$/, "")}%`;
}

export function goalProgress(ctx: FinanceContext): GoalProgress[] {
  const { dataset, policy, now } = ctx;
  const currentMonth = monthOf(istDate(now));
  return dataset.goals
    .map((goal): GoalProgress => {
      const target = goal.targetAmount.amountMinor;
      const allocated = goal.allocated.amountMinor;
      const rawBp = target > 0n ? divRound(allocated * 10_000n, target) : 0n;
      const progressBp = Number(rawBp > 10_000n ? 10_000n : rawBp < 0n ? 0n : rawBp);
      const remaining = goal.targetAmount.subtract(goal.allocated);
      const reviewFreshness = evaluateFreshness(
        goal.lastReviewedAt,
        "goal_review",
        policy,
        now,
      ).status;

      if (remaining.isZero() || remaining.isNegative()) {
        return {
          goal,
          progressBp,
          remaining: Money.zero(),
          monthsRemaining: null,
          requiredMonthly: null,
          status: "achieved",
          reviewFreshness,
        };
      }
      if (goal.targetDate === null) {
        return {
          goal,
          progressBp,
          remaining,
          monthsRemaining: null,
          requiredMonthly: null,
          status: "no_date",
          reviewFreshness,
        };
      }
      const months = monthIndex(monthOf(goal.targetDate)) - monthIndex(currentMonth) + 1;
      if (months < 1) {
        return {
          goal,
          progressBp,
          remaining,
          monthsRemaining: 0,
          requiredMonthly: null,
          status: "past_due",
          reviewFreshness,
        };
      }
      const requiredMonthly = Money.fromMinor(ceilDiv(remaining.amountMinor, BigInt(months)));
      const onTrack = goal.monthlyContributionTarget.compare(requiredMonthly) >= 0;
      return {
        goal,
        progressBp,
        remaining,
        monthsRemaining: months,
        requiredMonthly,
        status: onTrack ? "on_track" : "behind",
        reviewFreshness,
      };
    })
    .sort((a, b) => a.goal.priority - b.goal.priority || a.goal.name.localeCompare(b.goal.name));
}
