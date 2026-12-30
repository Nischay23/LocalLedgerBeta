import type { Status } from "@/components/ui/status-badge";
import type { FreshnessStatus } from "@/modules/finance/freshness";
import type { GoalStatus } from "@/modules/finance/goals";
import type { SourceDisplayState } from "@/modules/finance/data-quality";
import type { DataSource } from "@/modules/finance/schema";
import type { IssueSeverity } from "@/modules/finance/context";

/** "due in 3 days", "due tomorrow", "due today", "overdue by 2 days". */
export function dueText(daysUntilDue: number): string {
  if (daysUntilDue === 0) return "due today";
  if (daysUntilDue === 1) return "due tomorrow";
  if (daysUntilDue > 1) return `due in ${daysUntilDue} days`;
  const late = -daysUntilDue;
  return `overdue by ${late} ${late === 1 ? "day" : "days"}`;
}

export const FRESHNESS_BADGE: Record<FreshnessStatus, { status: Status; label: string }> = {
  fresh: { status: "success", label: "Fresh" },
  stale: { status: "warning", label: "Stale" },
  missing: { status: "danger", label: "Missing" },
  unconfigured: { status: "neutral", label: "No limit set" },
};

export const SOURCE_STATE_BADGE: Record<SourceDisplayState, { status: Status; label: string }> = {
  fresh: { status: "success", label: "Fresh" },
  stale: { status: "warning", label: "Stale" },
  disconnected: { status: "neutral", label: "Disconnected" },
  unconfigured: { status: "neutral", label: "No limit set" },
  never: { status: "warning", label: "Never synced" },
};

export const CONNECTION_LABEL: Record<DataSource["connectionState"], string> = {
  manual_import: "Manual import",
  connected: "Connected",
  disconnected: "Disconnected",
  unsupported: "Unsupported",
};

export const GOAL_STATUS_BADGE: Record<GoalStatus, { status: Status; label: string }> = {
  achieved: { status: "success", label: "Achieved" },
  on_track: { status: "success", label: "On track" },
  behind: { status: "warning", label: "Behind" },
  no_date: { status: "neutral", label: "No target date" },
  past_due: { status: "danger", label: "Past target date" },
};

export const SEVERITY_BADGE: Record<IssueSeverity, { status: Status; label: string }> = {
  danger: { status: "danger", label: "Needs attention" },
  warning: { status: "warning", label: "Warning" },
  info: { status: "info", label: "For your information" },
};
