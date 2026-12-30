import { addDays, daysBetween, formatDate, istDate } from "@/lib/dates";
import { Money } from "@/lib/money";
import { allCardPositions } from "./card";
import {
  accountConflicts,
  issueFromFreshness,
  latestSnapshot,
  oldestInstant,
  worstFreshness,
  type DataIssue,
  type FinanceContext,
} from "./context";
import { evaluateFreshness, type FreshnessResult, type FreshnessStatus } from "./freshness";

export type AvailabilityStatus = "complete" | "incomplete";

export interface ComponentInput {
  id: string;
  label: string;
  amount: Money;
  dueDate?: string;
  observedAt: string | null;
  freshness: FreshnessStatus;
  sourceLabel: string;
}

export type ComponentKey =
  | "eligible_cleared_cash"
  | "unpaid_essential_obligations_in_horizon"
  | "unpaid_card_statement_due"
  | "unbilled_card_spend_since_last_statement"
  | "planned_savings_and_investment_contributions"
  | "protected_minimum_cash_buffer";

export interface AvailabilityComponent {
  key: ComponentKey;
  label: string;
  /** +1 adds to the result, -1 subtracts from it. */
  sign: 1 | -1;
  amount: Money;
  inputs: ComponentInput[];
  freshness: FreshnessStatus;
  asOf: string | null;
  note?: string;
}

export interface AvailableToSpendResult {
  amount: Money;
  status: AvailabilityStatus;
  horizon: { from: string; to: string; label: string };
  components: AvailabilityComponent[];
  issues: DataIssue[];
  asOf: string | null;
  formula: string;
  shortfall: boolean;
}

export const AVAILABLE_TO_SPEND_FORMULA =
  "available to spend = eligible cleared cash - unpaid essential obligations in horizon - unpaid card statement due - unbilled card spend since last statement - planned savings and investment contributions - protected minimum cash buffer";

const input = (
  id: string,
  label: string,
  amount: Money,
  observedAt: string | null,
  freshness: FreshnessResult,
  sourceLabel: string,
  dueDate?: string,
): ComponentInput => ({
  id,
  label,
  amount,
  observedAt,
  freshness: freshness.status,
  sourceLabel,
  ...(dueDate ? { dueDate } : {}),
});

function component(
  key: ComponentKey,
  label: string,
  sign: 1 | -1,
  inputs: ComponentInput[],
  extra: { amount?: Money; note?: string } = {},
): AvailabilityComponent {
  // Deterministic presentation: independent of the order records were stored in.
  const ordered = [...inputs].sort((a, b) => {
    const byDue = (a.dueDate ?? "").localeCompare(b.dueDate ?? "");
    return byDue !== 0 ? byDue : a.id.localeCompare(b.id);
  });
  return {
    key,
    label,
    sign,
    amount: extra.amount ?? Money.sum(ordered.map((i) => i.amount)),
    inputs: ordered,
    freshness: worstFreshness(ordered.map((i) => ({ status: i.freshness }))),
    asOf: oldestInstant(ordered.map((i) => i.observedAt)),
    ...(extra.note ? { note: extra.note } : {}),
  };
}

/**
 * Available to spend (docs/06, approved formula including the unbilled-card term). Each term is
 * counted once, the horizon is the date of the next payday (exclusive), credit limits and
 * overdrafts are never cash, and any stale, missing or unconfigured input makes the result
 * "incomplete" - a conservative estimate, never false precision.
 */
export function computeAvailableToSpend(ctx: FinanceContext): AvailableToSpendResult {
  const { dataset, policy, now } = ctx;
  const { settings } = dataset;
  const today = istDate(now);
  const horizonEnd = settings.nextPaydayDate;
  const issues: DataIssue[] = accountConflicts(dataset);

  const horizonOk = daysBetween(today, horizonEnd) > 0;
  if (!horizonOk) {
    issues.push({
      code: "payday_invalid",
      severity: "danger",
      subject: "settings",
      message: "The next payday date is not in the future, so the planning horizon is undefined.",
    });
  }
  const horizonLabel = `${formatDate(today)} to ${formatDate(addDays(horizonEnd, -1))} (before next payday on ${formatDate(horizonEnd)})`;

  // 1. Eligible cleared cash: bank balances only. Credit limits, overdraft limits, deposits,
  //    funds and shares are not cash for this purpose.
  const cashInputs: ComponentInput[] = [];
  for (const account of dataset.accounts.filter((a) => a.kind === "bank")) {
    const snap = latestSnapshot(dataset, account.id);
    if (!snap || snap.value === null) {
      issues.push({
        code: "missing",
        severity: "danger",
        subject: account.id,
        message: `${account.name}: no cleared balance is available.`,
      });
      continue;
    }
    const f = evaluateFreshness(snap.observedAt, snap.freshnessKind, policy, now);
    const issue = issueFromFreshness(account.id, account.name, f);
    if (issue) issues.push(issue);
    cashInputs.push(
      input(account.id, account.name, snap.value, snap.observedAt, f, snap.source.label),
    );
  }
  if (cashInputs.length === 0) {
    issues.push({
      code: "no_cash_accounts",
      severity: "danger",
      subject: "cash",
      message: "No bank balance is available, so cash cannot be determined.",
    });
  }

  // 2. Unpaid essential obligations due before the next payday (overdue items included).
  const scheduleInputs: ComponentInput[] = [];
  for (const o of dataset.obligations) {
    if (!o.essential || o.status !== "unpaid" || !(o.dueDate < horizonEnd)) continue;
    const f = evaluateFreshness(o.confirmedAt, "schedule", policy, now);
    const issue = issueFromFreshness(o.id, o.name, f);
    if (issue) issues.push(issue);
    scheduleInputs.push(input(o.id, o.name, o.amount, o.confirmedAt, f, o.source.label, o.dueDate));
  }

  // 3 and 4. Card obligations: unpaid statement due and unbilled spend, each counted once.
  const statementInputs: ComponentInput[] = [];
  const unbilledInputs: ComponentInput[] = [];
  for (const pos of allCardPositions(ctx)) {
    const account = dataset.accounts.find((a) => a.id === pos.accountId);
    const name = account?.name ?? pos.accountId;
    if (pos.windowUnknown || !pos.statement || !pos.statementFreshness) {
      const debt = latestSnapshot(dataset, pos.accountId);
      if (pos.accountId.startsWith("statement/") && debt?.kind === "outstanding" && debt.value) {
        const freshness = evaluateFreshness(debt.observedAt, debt.freshnessKind, policy, now);
        statementInputs.push(
          input(
            pos.accountId,
            name + " closing debt",
            debt.value,
            debt.observedAt,
            freshness,
            debt.source.label,
          ),
        );
        issues.push({
          code: "no_statement",
          severity: "warning",
          subject: pos.accountId,
          message: name + " closing debt reserved. Payment date and minimum are unknown.",
        });
        continue;
      }
      issues.push({
        code: "no_statement",
        severity: "danger",
        subject: pos.accountId,
        message: `${name}: no statement exists, so billed and unbilled spend cannot be separated.`,
      });
      continue;
    }
    const sIssue = issueFromFreshness(pos.accountId, `${name} statement`, pos.statementFreshness);
    if (sIssue) issues.push(sIssue);
    const lIssue = issueFromFreshness(pos.accountId, `${name} ledger`, pos.ledgerFreshness);
    if (lIssue) issues.push(lIssue);
    if (pos.creditIgnored) {
      issues.push({
        code: "credit_ignored",
        severity: "info",
        subject: pos.accountId,
        message: `${name}: credits since the statement exceeded spend; the credit is not treated as cash.`,
      });
    }
    if (!pos.unpaidStatement.isZero()) {
      statementInputs.push(
        input(
          `${pos.accountId}:statement`,
          `${name} statement (${pos.statement.statementDate})`,
          pos.unpaidStatement,
          pos.statement.observedAt,
          pos.statementFreshness,
          pos.statement.source.label,
          pos.statement.dueDate,
        ),
      );
    }
    unbilledInputs.push(
      input(
        `${pos.accountId}:unbilled`,
        `${name} spend since ${formatDate(pos.statement.statementDate)}`,
        pos.unbilledSpend,
        pos.ledgerFreshness.observedAt,
        pos.ledgerFreshness,
        "Card ledger",
      ),
    );
  }

  // 5. Planned savings and investment contributions before the next payday.
  const savingsInputs: ComponentInput[] = [];
  for (const p of dataset.plannedContributions) {
    if (p.status !== "unpaid" || !(p.dueDate < horizonEnd)) continue;
    const f = evaluateFreshness(p.confirmedAt, "schedule", policy, now);
    const issue = issueFromFreshness(p.id, p.name, f);
    if (issue) issues.push(issue);
    savingsInputs.push(input(p.id, p.name, p.amount, p.confirmedAt, f, p.source.label, p.dueDate));
  }

  // 6. Protected minimum cash buffer (owner setting) and the payday setting share one freshness check.
  const settingFresh = evaluateFreshness(settings.settingsConfirmedAt, "setting", policy, now);
  const settingIssue = issueFromFreshness("settings", "Buffer and payday settings", settingFresh);
  if (settingIssue) issues.push(settingIssue);
  const bufferInputs = [
    input(
      "buffer",
      "Protected minimum cash buffer",
      settings.protectedBuffer,
      settings.settingsConfirmedAt,
      settingFresh,
      "Owner setting",
    ),
  ];

  const components: AvailabilityComponent[] = [
    component("eligible_cleared_cash", "Eligible cleared cash", 1, cashInputs),
    component(
      "unpaid_essential_obligations_in_horizon",
      "Unpaid essential obligations before next payday",
      -1,
      scheduleInputs,
    ),
    component("unpaid_card_statement_due", "Unpaid card statement due", -1, statementInputs),
    component(
      "unbilled_card_spend_since_last_statement",
      "Unbilled card spend since last statement",
      -1,
      unbilledInputs,
      {
        note: "Counted once: only spend dated after the statement date, and pending items replaced by posted ones are excluded.",
      },
    ),
    component(
      "planned_savings_and_investment_contributions",
      "Planned savings and investment contributions",
      -1,
      savingsInputs,
    ),
    component("protected_minimum_cash_buffer", "Protected minimum cash buffer", -1, bufferInputs),
  ];

  issues.sort((a, b) => a.subject.localeCompare(b.subject) || a.code.localeCompare(b.code));

  const amount = components.reduce(
    (acc, c) => (c.sign === 1 ? acc.add(c.amount) : acc.subtract(c.amount)),
    Money.zero(),
  );
  const allFreshInputs = components.every((c) => c.freshness === "fresh");
  const blocking = issues.some((i) => i.code !== "credit_ignored");
  const complete = allFreshInputs && !blocking && horizonOk;

  return {
    amount,
    status: complete ? "complete" : "incomplete",
    horizon: { from: today, to: horizonEnd, label: horizonLabel },
    components,
    issues,
    asOf: oldestInstant(components.flatMap((c) => c.inputs.map((i) => i.observedAt))),
    formula: AVAILABLE_TO_SPEND_FORMULA,
    shortfall: amount.isNegative(),
  };
}

export interface PurchaseCheck {
  purchase: Money;
  availableBefore: Money;
  availableAfter: Money;
  /** True when the purchase fits inside available-to-spend without touching protected amounts. */
  fits: boolean;
  /** How much the purchase exceeds available-to-spend (zero when it fits). */
  shortfall: Money;
  status: AvailabilityStatus;
  issues: DataIssue[];
}

/** Deterministic what-if for a single purchase. Guidance only; it never changes any record. */
export function checkPurchase(ctx: FinanceContext, purchase: Money): PurchaseCheck {
  const base = computeAvailableToSpend(ctx);
  const after = base.amount.subtract(purchase);
  const fits = !after.isNegative() && !purchase.isNegative();
  return {
    purchase,
    availableBefore: base.amount,
    availableAfter: after,
    fits,
    shortfall: after.isNegative() ? after.negate() : Money.zero(),
    status: base.status,
    issues: base.issues,
  };
}
