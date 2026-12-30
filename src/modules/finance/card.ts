import { Money } from "@/lib/money";
import { evaluateFreshness, type FreshnessResult } from "./freshness";
import { evaluateSourceFreshness, sourceById, type FinanceContext } from "./context";
import type { CardStatement } from "./schema";

export interface CardPosition {
  accountId: string;
  statement: CardStatement | null;
  /** Statement total due minus payments already made against it (never negative). */
  unpaidStatement: Money;
  /** Spend since the last statement date that no statement includes yet. Counted once. */
  unbilledSpend: Money;
  unbilledTransactionIds: string[];
  /** Pending items replaced by a posted item: excluded so nothing is counted twice. */
  supersededTransactionIds: string[];
  statementFreshness: FreshnessResult | null;
  ledgerFreshness: FreshnessResult;
  /** True when no statement exists, so billed and unbilled spend cannot be told apart. */
  windowUnknown: boolean;
  /** Credits since the statement that exceeded spend (ignored, never treated as cash). */
  creditIgnored: boolean;
}

/**
 * Card obligations (docs/06): unpaid statement due plus unbilled spend since the last statement,
 * each counted once. Credit limits are never read here and never count as money.
 */
export function cardPosition(ctx: FinanceContext, accountId: string): CardPosition {
  const { dataset, policy, now } = ctx;
  const account = dataset.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error(`Unknown account: ${accountId}`);
  const source = sourceById(dataset, account.sourceId);
  if (!source) throw new Error(`Unknown source for account: ${accountId}`);

  const statement = dataset.cardStatements.find((s) => s.accountId === accountId) ?? null;
  const zero = Money.zero();
  const ledgerFreshness = evaluateSourceFreshness(source, policy, now);

  if (!statement) {
    return {
      accountId,
      statement: null,
      unpaidStatement: zero,
      unbilledSpend: zero,
      unbilledTransactionIds: [],
      supersededTransactionIds: [],
      statementFreshness: null,
      ledgerFreshness,
      windowUnknown: true,
      creditIgnored: false,
    };
  }

  const owed = statement.totalDue.subtract(statement.amountPaid);
  const unpaidStatement = owed.isNegative() ? zero : owed;

  const superseded = new Set<string>();
  // Manual cards have an aggregate only. Never add it to ledger activity.
  let spend = accountId.startsWith("manual/") ? (statement.verifiedUnbilled ?? zero) : zero;
  const ids: string[] = [];
  for (const t of accountId.startsWith("manual/") && statement.verifiedUnbilled
    ? []
    : dataset.transactions) {
    if (t.accountId !== accountId) continue;
    if (t.postedDate <= statement.statementDate) continue; // already inside the statement
    if (t.kind !== "expense" && t.kind !== "refund") continue; // payments settle the statement
    if (t.supersededBy !== undefined) {
      superseded.add(t.id);
      continue;
    }
    spend = spend.subtract(t.amount); // spend is negative on the card, so subtracting adds it
    ids.push(t.id);
  }
  const creditIgnored = spend.isNegative();

  return {
    accountId,
    statement,
    unpaidStatement,
    unbilledSpend: creditIgnored ? zero : spend,
    unbilledTransactionIds: ids,
    supersededTransactionIds: [...superseded],
    statementFreshness: evaluateFreshness(statement.observedAt, "card_statement", policy, now),
    ledgerFreshness,
    windowUnknown: false,
    creditIgnored,
  };
}

export function allCardPositions(ctx: FinanceContext): CardPosition[] {
  return ctx.dataset.accounts
    .filter((a) => a.kind === "credit_card")
    .map((a) => cardPosition(ctx, a.id));
}
