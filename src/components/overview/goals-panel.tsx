import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatBasisPoints, type GoalProgress } from "@/modules/finance/goals";
import { MoneyText, Panel } from "./parts";
import { GOAL_STATUS_BADGE } from "./text";

export function GoalsPanel({ goals }: { goals: GoalProgress[] }) {
  return (
    <Panel id="goals" title="Goal progress">
      <ul className="space-y-2">
        {goals.map((g) => {
          const badge = GOAL_STATUS_BADGE[g.status];
          const percent = formatBasisPoints(g.progressBp);
          return (
            <li key={g.goal.id}>
              <div className="flex flex-wrap items-center justify-between gap-1">
                <p className="font-medium">{g.goal.name}</p>
                <span className="flex flex-wrap gap-0.5">
                  <StatusBadge status={badge.status} label={badge.label} />
                  {g.reviewFreshness === "stale" && (
                    <StatusBadge status="warning" label="Review overdue" />
                  )}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={`${g.goal.name} progress`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={g.progressBp / 100}
                aria-valuetext={`${percent} of ${formatMoney(g.goal.targetAmount)}`}
                className="mt-0.5 h-1 overflow-hidden rounded-sm bg-sunken"
              >
                <div className="h-full bg-primary" style={{ width: `${g.progressBp / 100}%` }} />
              </div>
              <p className="mt-0.5 text-caption text-muted">
                {percent} &middot; <MoneyText value={g.goal.allocated} /> of{" "}
                <MoneyText value={g.goal.targetAmount} />
                {g.goal.targetDate ? ` by ${formatDate(g.goal.targetDate)}` : ""}
              </p>
              {g.requiredMonthly && (
                <p className="text-caption text-muted">
                  Needs <MoneyText value={g.requiredMonthly} /> a month for {g.monthsRemaining}{" "}
                  month(s); your plan is <MoneyText value={g.goal.monthlyContributionTarget} />.
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
