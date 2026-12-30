import { parseInstant } from "@/lib/dates";
import {
  evaluateFreshness,
  type FreshnessPolicy,
  type FreshnessResult,
  type FreshnessStatus,
} from "./freshness";
import type { Account, DataSource, Dataset, Snapshot } from "./schema";

/**
 * Everything a deterministic financial service needs. `now` is injected (never read from the
 * system clock) so results are reproducible; `policy` holds the per-kind maximum ages.
 */
export interface FinanceContext {
  dataset: Dataset & {
    portfolio?: import("../portfolio/engine").Portfolio;
    plan?: import("../planning/plan").Plan;
  };
  policy: FreshnessPolicy;
  now: string;
}

export type IssueSeverity = "danger" | "warning" | "info";

export function accountConflicts(dataset: FinanceContext["dataset"]): DataIssue[] {
  return (dataset.plan?.register ?? [])
    .filter((row) => row.overlap)
    .map((row) => ({
      code: "missing",
      severity: "danger",
      subject: "manual/" + row.id,
      message:
        row.details.name +
        " is excluded because a statement from the same provider may cover it. Review the match in Accounts.",
    }));
}

export interface DataIssue {
  code:
    | "stale"
    | "missing"
    | "unconfigured"
    | "unvalued"
    | "no_statement"
    | "payday_invalid"
    | "no_cash_accounts"
    | "credit_ignored";
  severity: IssueSeverity;
  /** Id of the account, source or setting the issue is about. */
  subject: string;
  message: string;
}

const SEVERITY_ORDER: Record<IssueSeverity, number> = { danger: 0, warning: 1, info: 2 };
export const compareSeverity = (a: IssueSeverity, b: IssueSeverity) =>
  SEVERITY_ORDER[a] - SEVERITY_ORDER[b];

const FRESHNESS_RANK: Record<FreshnessStatus, number> = {
  fresh: 0,
  stale: 1,
  unconfigured: 2,
  missing: 3,
};

/** The least trustworthy status in a set; "fresh" for an empty set. */
export function worstFreshness(results: readonly { status: FreshnessStatus }[]): FreshnessStatus {
  return results.reduce<FreshnessStatus>(
    (worst, r) => (FRESHNESS_RANK[r.status] > FRESHNESS_RANK[worst] ? r.status : worst),
    "fresh",
  );
}

/** The oldest instant in a list (ignoring nulls), or null when there is none. */
export function oldestInstant(instants: readonly (string | null)[]): string | null {
  const present = instants.filter((i): i is string => i !== null);
  if (present.length === 0) return null;
  return present.reduce((a, b) => (parseInstant(a) <= parseInstant(b) ? a : b));
}

export function issueFromFreshness(
  subject: string,
  label: string,
  r: FreshnessResult,
): DataIssue | null {
  if (r.status === "fresh") return null;
  const code = r.status;
  return {
    code,
    severity: r.status === "stale" ? "warning" : r.status === "missing" ? "danger" : "warning",
    subject,
    message: `${label}: ${r.reason}`,
  };
}

/** Freshness of a data source; a source with no configured kind can never be called fresh. */
export function evaluateSourceFreshness(
  source: DataSource,
  policy: FreshnessPolicy,
  now: string,
): FreshnessResult {
  if (source.freshnessKind === null) {
    return {
      status: "unconfigured",
      observedAt: source.lastSyncedAt,
      ageDays: null,
      maxAgeDays: null,
      reason: "No freshness limit applies to this source.",
    };
  }
  return evaluateFreshness(source.lastSyncedAt, source.freshnessKind, policy, now);
}

export function accountById(dataset: Dataset, id: string): Account | undefined {
  return dataset.accounts.find((a) => a.id === id);
}

export function sourceById(dataset: Dataset, id: string): DataSource | undefined {
  return dataset.sources.find((s) => s.id === id);
}

/** Snapshots of one account, newest first. History is never overwritten (doc 04). */
export function snapshotsOf(dataset: Dataset, accountId: string): Snapshot[] {
  return dataset.snapshots
    .filter((s) => s.accountId === accountId)
    .sort((a, b) => parseInstant(b.observedAt) - parseInstant(a.observedAt));
}

export function latestSnapshot(dataset: Dataset, accountId: string): Snapshot | undefined {
  return snapshotsOf(dataset, accountId)[0];
}

/** The most recent earlier snapshot that has a value (used to describe what changed). */
export function previousValuedSnapshot(dataset: Dataset, accountId: string): Snapshot | undefined {
  const [, ...rest] = snapshotsOf(dataset, accountId);
  return rest.find((s) => s.value !== null);
}
