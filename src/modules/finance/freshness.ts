import { DAY_MS, parseInstant } from "@/lib/dates";

/**
 * What kind of fact a value is, so each can have its own maximum age (ADR-0008 amendment:
 * source-specific freshness rules, owner-configurable, no "complete" label without a threshold).
 */
export const FRESHNESS_KINDS = [
  "bank_balance",
  "card_ledger",
  "card_statement",
  "schedule",
  "setting",
  "mf_valuation",
  "loan_balance",
  "manual_balance",
  "goal_review",
  "market_price",
] as const;

export type FreshnessKind = (typeof FRESHNESS_KINDS)[number];

/** Maximum age in whole days per kind. A missing entry means "not configured". */
export type FreshnessPolicy = Partial<Record<FreshnessKind, number>>;

export type FreshnessStatus = "fresh" | "stale" | "missing" | "unconfigured";

export interface FreshnessResult {
  status: FreshnessStatus;
  observedAt: string | null;
  ageDays: number | null;
  maxAgeDays: number | null;
  /** Plain-language explanation for the UI and for Assistant. */
  reason: string;
}

export function evaluateFreshness(
  observedAt: string | null,
  kind: FreshnessKind,
  policy: FreshnessPolicy,
  now: string,
): FreshnessResult {
  const maxAgeDays = policy[kind];
  if (observedAt === null) {
    return {
      status: "missing",
      observedAt,
      ageDays: null,
      maxAgeDays: maxAgeDays ?? null,
      reason: "No observation exists.",
    };
  }
  if (maxAgeDays === undefined || !Number.isInteger(maxAgeDays) || maxAgeDays < 1) {
    return {
      status: "unconfigured",
      observedAt,
      ageDays: null,
      maxAgeDays: null,
      reason: `No freshness limit is configured for ${kind}, so this cannot be called complete.`,
    };
  }
  const elapsed = parseInstant(now) - parseInstant(observedAt);
  if (elapsed < 0) {
    return {
      status: "stale",
      observedAt,
      ageDays: 0,
      maxAgeDays,
      reason: "The observation is dated in the future, so it cannot be trusted.",
    };
  }
  const ageDays = Math.floor(elapsed / DAY_MS);
  if (elapsed <= maxAgeDays * DAY_MS) {
    return {
      status: "fresh",
      observedAt,
      ageDays,
      maxAgeDays,
      reason: `Updated ${ageDays} day(s) ago; the limit is ${maxAgeDays}.`,
    };
  }
  return {
    status: "stale",
    observedAt,
    ageDays,
    maxAgeDays,
    reason: `Updated ${ageDays} day(s) ago, which is beyond the ${maxAgeDays}-day limit.`,
  };
}

export const FRESHNESS_LABELS: Record<FreshnessStatus, string> = {
  fresh: "Fresh",
  stale: "Stale",
  missing: "Missing",
  unconfigured: "No limit set",
};

/** A set of inputs is complete only if every one of them is fresh. */
export function allFresh(results: readonly { status: FreshnessStatus }[]): boolean {
  return results.every((r) => r.status === "fresh");
}
