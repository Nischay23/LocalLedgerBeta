import { addDays, daysBetween, istDate } from "@/lib/dates";
import { Money } from "@/lib/money";
import { allCardPositions } from "./card";
import type { FinanceContext } from "./context";
import { evaluateFreshness, type FreshnessStatus } from "./freshness";
import type { Obligation } from "./schema";

export type ObligationKind = Obligation["kind"] | "card_statement";

export interface UpcomingObligation {
  id: string;
  name: string;
  kind: ObligationKind;
  amount: Money;
  /** Extra figure for card statements. */
  minimumDue?: Money;
  dueDate: string;
  /** Negative when overdue. */
  daysUntilDue: number;
  overdue: boolean;
  /** Due before the next payday, so it is inside the available-to-spend horizon. */
  withinHorizon: boolean;
  essential: boolean;
  observedAt: string;
  sourceLabel: string;
  freshness: FreshnessStatus;
}

export interface UpcomingObligations {
  items: UpcomingObligation[];
  total: Money;
  windowDays: number;
  windowEnd: string;
}

/**
 * Unpaid obligations (including overdue ones) due within the window, plus unpaid card
 * statements, sorted by due date. Paid items never appear.
 */
export function upcomingObligations(ctx: FinanceContext, withinDays?: number): UpcomingObligations {
  const { dataset, policy, now } = ctx;
  const today = istDate(now);
  const windowDays = withinDays ?? dataset.settings.upcomingWindowDays;
  const windowEnd = addDays(today, windowDays);
  const horizonEnd = dataset.settings.nextPaydayDate;
  const items: UpcomingObligation[] = [];

  for (const o of dataset.obligations) {
    if (o.status !== "unpaid" || o.dueDate > windowEnd) continue;
    const days = daysBetween(today, o.dueDate);
    items.push({
      id: o.id,
      name: o.name,
      kind: o.kind,
      amount: o.amount,
      dueDate: o.dueDate,
      daysUntilDue: days,
      overdue: days < 0,
      withinHorizon: o.dueDate < horizonEnd,
      essential: o.essential,
      observedAt: o.confirmedAt,
      sourceLabel: o.source.label,
      freshness: evaluateFreshness(o.confirmedAt, "schedule", policy, now).status,
    });
  }

  for (const pos of allCardPositions(ctx)) {
    const account = dataset.accounts.find((a) => a.id === pos.accountId);
    if (!pos.statement || pos.unpaidStatement.isZero() || pos.statement.dueDate > windowEnd)
      continue;
    const days = daysBetween(today, pos.statement.dueDate);
    items.push({
      id: `${pos.accountId}:statement`,
      name: `${account?.name ?? pos.accountId} statement`,
      kind: "card_statement",
      amount: pos.unpaidStatement,
      minimumDue: pos.statement.minimumDue,
      dueDate: pos.statement.dueDate,
      daysUntilDue: days,
      overdue: days < 0,
      withinHorizon: pos.statement.dueDate < horizonEnd,
      essential: true,
      observedAt: pos.statement.observedAt,
      sourceLabel: pos.statement.source.label,
      freshness: pos.statementFreshness?.status ?? "missing",
    });
  }

  items.sort((a, b) =>
    a.dueDate === b.dueDate ? a.id.localeCompare(b.id) : a.dueDate < b.dueDate ? -1 : 1,
  );
  return { items, total: Money.sum(items.map((i) => i.amount)), windowDays, windowEnd };
}

export interface UpcomingContribution {
  id: string;
  name: string;
  kind: "sip" | "goal_transfer";
  amount: Money;
  dueDate: string;
  daysUntilDue: number;
  goalId?: string;
}

/** Planned SIPs and goal transfers that are still unpaid, due within the window. */
export function upcomingContributions(
  ctx: FinanceContext,
  withinDays?: number,
): UpcomingContribution[] {
  const today = istDate(ctx.now);
  const windowEnd = addDays(today, withinDays ?? ctx.dataset.settings.upcomingWindowDays);
  return ctx.dataset.plannedContributions
    .filter((p) => p.status === "unpaid" && p.dueDate <= windowEnd)
    .map((p) => ({
      id: p.id,
      name: p.name,
      kind: p.kind,
      amount: p.amount,
      dueDate: p.dueDate,
      daysUntilDue: daysBetween(today, p.dueDate),
      ...(p.goalId ? { goalId: p.goalId } : {}),
    }))
    .sort((a, b) =>
      a.dueDate === b.dueDate ? a.id.localeCompare(b.id) : a.dueDate < b.dueDate ? -1 : 1,
    );
}
