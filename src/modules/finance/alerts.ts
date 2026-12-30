import { daysBetween, formatDate, istDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import {
  compareSeverity,
  latestSnapshot,
  type FinanceContext,
  type IssueSeverity,
} from "./context";
import { dataQuality } from "./data-quality";
import { allCardPositions } from "./card";
import { evaluateFreshness } from "./freshness";
import { computeAvailableToSpend } from "./safe-to-spend";

export interface Alert {
  /** Deduplication key: the same event never produces two alerts. */
  id: string;
  ruleId: string;
  ruleVersion: number;
  severity: IssueSeverity;
  title: string;
  /** "Why am I seeing this?" in plain language. */
  why: string;
  /** The trigger values, as text. */
  values: Record<string, string>;
  link: string;
  triggeredAt: string;
}

/**
 * Deterministic alert rules (doc 15 alert quality): each alert carries its rule id and version,
 * trigger values, an explanation and a link, and is deduplicated by key. No model is involved.
 */
export function computeAlerts(ctx: FinanceContext): Alert[] {
  const { dataset, policy, now } = ctx;
  const today = istDate(now);
  const alerts: Alert[] = [];
  const add = (a: Omit<Alert, "ruleVersion" | "triggeredAt">) =>
    alerts.push({ ...a, ruleVersion: 1, triggeredAt: now });

  const quality = dataQuality(ctx);
  for (const s of quality.sources) {
    if (s.state === "stale") {
      add({
        id: `stale-source:${s.id}`,
        ruleId: "stale-source",
        severity: "warning",
        title: `${s.name} are out of date`,
        why: `${s.freshness.reason} Totals that rely on it are labelled incomplete.`,
        values: {
          ageDays: String(s.ageDays ?? ""),
          maxAgeDays: String(s.freshness.maxAgeDays ?? ""),
        },
        link: "/settings",
      });
    } else if (s.state === "disconnected") {
      add({
        id: `disconnected-source:${s.id}`,
        ruleId: "disconnected-source",
        severity: "warning",
        title: `${s.name} is disconnected`,
        why: "A disconnected source cannot update, so nothing from it is shown as current.",
        values: { lastSyncedAt: s.lastSyncedAt ?? "never" },
        link: "/settings",
      });
    }
  }

  for (const account of dataset.accounts) {
    if (account.kind === "credit_card") continue;
    const snap = latestSnapshot(dataset, account.id);
    if (snap && snap.value === null) {
      add({
        id: `unvalued-holding:${account.id}`,
        ruleId: "unvalued-holding",
        severity: "warning",
        title: `${account.name} has no value yet`,
        why: `It is excluded from net worth until these are available: ${snap.missingInputs?.join(", ") ?? "inputs"}.`,
        values: { missing: snap.missingInputs?.join(", ") ?? "" },
        link: "/portfolio",
      });
    }
  }

  for (const pos of allCardPositions(ctx)) {
    if (!pos.statement || pos.unpaidStatement.isZero()) continue;
    const days = daysBetween(today, pos.statement.dueDate);
    if (days <= dataset.settings.cardDueSoonDays) {
      const name = dataset.accounts.find((a) => a.id === pos.accountId)?.name ?? pos.accountId;
      add({
        id: `card-due:${pos.accountId}:${pos.statement.statementDate}`,
        ruleId: "card-due-soon",
        severity: days < 0 ? "danger" : "warning",
        title: `${name} payment of ${formatMoney(pos.unpaidStatement)} ${days < 0 ? "was due" : "is due"} on ${formatDate(pos.statement.dueDate)}`,
        why: `The statement due date is ${days < 0 ? `${-days} day(s) ago` : `in ${days} day(s)`}; the alert window is ${dataset.settings.cardDueSoonDays} days.`,
        values: {
          dueDate: pos.statement.dueDate,
          unpaid: formatMoney(pos.unpaidStatement),
          minimumDue: formatMoney(pos.statement.minimumDue),
        },
        link: "/",
      });
    }
  }

  const availability = computeAvailableToSpend(ctx);
  if (availability.shortfall) {
    add({
      id: "shortfall:available-to-spend",
      ruleId: "shortfall",
      severity: "danger",
      title: `Committed amounts exceed available cash by ${formatMoney(availability.amount.abs())}`,
      why: "Cash minus obligations, card dues, planned savings and the protected buffer is below zero for the horizon.",
      values: {
        availableToSpend: formatMoney(availability.amount),
        horizonEnd: availability.horizon.to,
      },
      link: "/",
    });
  }

  if (quality.unresolvedDuplicates > 0) {
    add({
      id: "unresolved-duplicates",
      ruleId: "unresolved-duplicates",
      severity: "info",
      title: `${quality.unresolvedDuplicates} possible duplicate transaction(s) need review`,
      why: "Ambiguous duplicates are never removed automatically. They stay in totals, counted conservatively, until you decide.",
      values: { count: String(quality.unresolvedDuplicates) },
      link: "/transactions",
    });
  }

  for (const g of dataset.goals) {
    const f = evaluateFreshness(g.lastReviewedAt, "goal_review", policy, now);
    if (f.status === "stale") {
      add({
        id: `goal-review:${g.id}`,
        ruleId: "goal-review-stale",
        severity: "info",
        title: `${g.name} has not been reviewed recently`,
        why: f.reason,
        values: { ageDays: String(f.ageDays ?? ""), maxAgeDays: String(f.maxAgeDays ?? "") },
        link: "/goals",
      });
    }
  }

  const seen = new Set<string>();
  return alerts
    .filter((a) => (seen.has(a.id) ? false : (seen.add(a.id), true)))
    .sort((a, b) => compareSeverity(a.severity, b.severity) || a.title.localeCompare(b.title));
}
