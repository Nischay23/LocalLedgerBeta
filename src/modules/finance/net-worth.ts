import { Money } from "@/lib/money";
import { cardPosition } from "./card";
import {
  accountConflicts,
  issueFromFreshness,
  latestSnapshot,
  oldestInstant,
  sourceById,
  worstFreshness,
  type DataIssue,
  type FinanceContext,
} from "./context";
import { evaluateFreshness, type FreshnessResult } from "./freshness";
import type { AccountKind } from "./schema";

export type NetWorthStatus = "complete" | "incomplete";

export interface NetWorthLine {
  accountId: string;
  name: string;
  side: "asset" | "liability";
  accountKind: AccountKind;
  value: Money | null;
  /** True when the value is included in the totals. */
  counted: boolean;
  observedAt: string | null;
  freshness: FreshnessResult;
  sourceLabel: string;
  basis?: string;
  note?: string;
}

export interface NetWorthResult {
  assets: Money;
  liabilities: Money;
  netWorth: Money;
  lines: NetWorthLine[];
  status: NetWorthStatus;
  issues: DataIssue[];
  /** Oldest observation among the counted lines. */
  asOf: string | null;
  formula: string;
  coverage: { counted: number; total: number };
}

const ASSET_KINDS: readonly AccountKind[] = [
  "bank",
  "deposit",
  "mutual_fund",
  "staff_equity",
  "broker_cash",
  "broker_holdings",
];

/**
 * net_worth = sum(eligible asset values) - sum(eligible liability values) (doc 06).
 * Credit limits are never assets. A value with no usable figure is excluded and flagged; a stale
 * value is counted but makes the result "incomplete" instead of falsely precise.
 */
export function computeNetWorth(ctx: FinanceContext): NetWorthResult {
  const { dataset, policy, now } = ctx;
  const lines: NetWorthLine[] = [];
  const conflicts = accountConflicts(dataset);
  const issues: DataIssue[] = [...conflicts];

  for (const account of dataset.accounts) {
    const source = sourceById(dataset, account.sourceId);
    const sourceLabel = source?.name ?? "Unknown source";

    // An imported closing debt is usable even when the due schedule is unavailable.
    if (account.kind === "credit_card" && !account.id.startsWith("statement/")) {
      const pos = cardPosition(ctx, account.id);
      const results = [
        pos.ledgerFreshness,
        ...(pos.statementFreshness ? [pos.statementFreshness] : []),
      ];
      const status = worstFreshness(results);
      const worst = results.find((r) => r.status === status) ?? pos.ledgerFreshness;
      const value = pos.windowUnknown ? null : pos.unpaidStatement.add(pos.unbilledSpend);
      lines.push({
        accountId: account.id,
        name: account.name,
        side: "liability",
        accountKind: account.kind,
        value,
        counted: value !== null,
        observedAt: oldestInstant([
          pos.statement?.observedAt ?? null,
          pos.ledgerFreshness.observedAt,
        ]),
        freshness: { ...worst, status },
        sourceLabel: "Statement due plus unbilled spend",
        note: "Credit limit is not counted as an asset or as available cash.",
      });
      if (pos.windowUnknown) {
        issues.push({
          code: "no_statement",
          severity: "danger",
          subject: account.id,
          message: `${account.name}: no statement, so the amount owed is unknown.`,
        });
      }
      for (const r of results) {
        const issue = issueFromFreshness(account.id, account.name, r);
        if (issue) issues.push(issue);
      }
      continue;
    }

    const snapshot = latestSnapshot(dataset, account.id);
    const side = ASSET_KINDS.includes(account.kind) ? "asset" : "liability";
    if (!snapshot) {
      const missing = evaluateFreshness(null, "manual_balance", policy, now);
      lines.push({
        accountId: account.id,
        name: account.name,
        side,
        accountKind: account.kind,
        value: null,
        counted: false,
        observedAt: null,
        freshness: missing,
        sourceLabel,
      });
      issues.push({
        code: "missing",
        severity: "danger",
        subject: account.id,
        message: `${account.name}: no balance or valuation exists.`,
      });
      continue;
    }

    const freshness = evaluateFreshness(snapshot.observedAt, snapshot.freshnessKind, policy, now);
    const counted = snapshot.value !== null;
    lines.push({
      accountId: account.id,
      name: account.name,
      side,
      accountKind: account.kind,
      value: snapshot.value,
      counted,
      observedAt: snapshot.observedAt,
      freshness,
      sourceLabel: snapshot.source.label,
      ...(snapshot.basis ? { basis: snapshot.basis } : {}),
      ...(counted
        ? {}
        : { note: `Excluded: missing ${snapshot.missingInputs?.join(" and ") ?? "inputs"}.` }),
    });
    if (!counted) {
      issues.push({
        code: "unvalued",
        severity: "warning",
        subject: account.id,
        message: `${account.name} is excluded from totals: missing ${snapshot.missingInputs?.join(" and ") ?? "inputs"}.`,
      });
    }
    const issue = issueFromFreshness(account.id, account.name, freshness);
    if (issue) issues.push(issue);
  }

  // Deterministic presentation: assets first, then liabilities, each by name; issues by subject.
  lines.sort((a, b) =>
    a.side === b.side ? a.name.localeCompare(b.name) : a.side === "asset" ? -1 : 1,
  );
  issues.sort((a, b) => a.subject.localeCompare(b.subject) || a.code.localeCompare(b.code));

  const sum = (side: "asset" | "liability") =>
    Money.sum(
      lines.filter((l) => l.side === side && l.counted && l.value).map((l) => l.value as Money),
    );
  const assets = sum("asset");
  const liabilities = sum("liability");
  const counted = lines.filter((l) => l.counted);
  const complete =
    conflicts.length === 0 && lines.every((l) => l.counted && l.freshness.status === "fresh");

  return {
    assets,
    liabilities,
    netWorth: assets.subtract(liabilities),
    lines,
    status: complete ? "complete" : "incomplete",
    issues,
    asOf: oldestInstant(counted.map((l) => l.observedAt)),
    formula: "net worth = counted assets - counted liabilities",
    coverage: { counted: counted.length, total: lines.length + conflicts.length },
  };
}
