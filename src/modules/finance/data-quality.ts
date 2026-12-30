import { ageInDays } from "@/lib/dates";
import { evaluateSourceFreshness, latestSnapshot, type FinanceContext } from "./context";
import type { FreshnessResult } from "./freshness";
import type { DataSource } from "./schema";

export type SourceDisplayState = "fresh" | "stale" | "disconnected" | "unconfigured" | "never";

export interface SourceQuality {
  id: string;
  name: string;
  kind: DataSource["kind"];
  connectionState: DataSource["connectionState"];
  lastSyncedAt: string | null;
  ageDays: number | null;
  freshness: FreshnessResult;
  state: SourceDisplayState;
  note?: string;
}

export interface DataQualityReport {
  sources: SourceQuality[];
  coverage: {
    freshSources: number;
    totalSources: number;
    /** Accounts whose latest value is usable (valued). */
    valuedAccounts: number;
    totalAccounts: number;
    unvaluedAccounts: string[];
  };
  unresolvedDuplicates: number;
  status: "complete" | "incomplete";
}

/** Source freshness and coverage (doc 22 connection states, doc 09 "is any record stale or missing?"). */
export function dataQuality(ctx: FinanceContext): DataQualityReport {
  const { dataset, policy, now } = ctx;
  const sources: SourceQuality[] = dataset.sources.map((s) => {
    const freshness = evaluateSourceFreshness(s, policy, now);
    let state: SourceDisplayState;
    if (s.connectionState === "disconnected") state = "disconnected";
    else if (s.lastSyncedAt === null) state = "never";
    else if (freshness.status === "fresh") state = "fresh";
    else if (freshness.status === "stale") state = "stale";
    else state = "unconfigured";
    return {
      id: s.id,
      name: s.name,
      kind: s.kind,
      connectionState: s.connectionState,
      lastSyncedAt: s.lastSyncedAt,
      ageDays: s.lastSyncedAt ? ageInDays(s.lastSyncedAt, now) : null,
      freshness,
      state,
      ...(s.note ? { note: s.note } : {}),
    };
  });

  const unvalued = dataset.accounts
    .filter((a) => {
      if (a.kind === "credit_card" && !a.id.startsWith("statement/"))
        return !dataset.cardStatements.some((c) => c.accountId === a.id);
      const snap = latestSnapshot(dataset, a.id);
      return !snap || snap.value === null;
    })
    .map((a) => a.id);

  const freshSources = sources.filter((s) => s.state === "fresh").length;
  return {
    sources,
    coverage: {
      freshSources,
      totalSources: sources.length,
      valuedAccounts: dataset.accounts.length - unvalued.length,
      totalAccounts: dataset.accounts.length,
      unvaluedAccounts: unvalued,
    },
    unresolvedDuplicates: dataset.unresolvedDuplicates.length,
    status: freshSources === sources.length && unvalued.length === 0 ? "complete" : "incomplete",
  };
}
