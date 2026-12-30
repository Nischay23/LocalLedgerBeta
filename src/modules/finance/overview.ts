import { computeAlerts, type Alert } from "./alerts";
import { summariseRecentMonths, type MonthSummary } from "./cash-flow";
import { recentChanges, type RecentChange } from "./changes";
import type { FinanceContext } from "./context";
import { dataQuality, type DataQualityReport } from "./data-quality";
import { goalProgress, type GoalProgress } from "./goals";
import { computeNetWorth, type NetWorthResult } from "./net-worth";
import {
  upcomingContributions,
  upcomingObligations,
  type UpcomingContribution,
  type UpcomingObligations,
} from "./obligations";
import { computeAvailableToSpend, type AvailableToSpendResult } from "./safe-to-spend";

export interface Overview {
  asOf: string;
  netWorth: NetWorthResult;
  availableToSpend: AvailableToSpendResult;
  monthly: MonthSummary[];
  obligations: UpcomingObligations;
  contributions: UpcomingContribution[];
  goals: GoalProgress[];
  changes: RecentChange[];
  alerts: Alert[];
  dataQuality: DataQualityReport;
}

/** Everything the Overview screen shows, computed by the same services Assistant will call as tools. */
export function buildOverview(ctx: FinanceContext): Overview {
  return {
    asOf: ctx.now,
    netWorth: computeNetWorth(ctx),
    availableToSpend: computeAvailableToSpend(ctx),
    monthly: summariseRecentMonths(ctx, 4),
    obligations: upcomingObligations(ctx),
    contributions: upcomingContributions(ctx),
    goals: goalProgress(ctx),
    changes: recentChanges(ctx),
    alerts: computeAlerts(ctx),
    dataQuality: dataQuality(ctx),
  };
}
