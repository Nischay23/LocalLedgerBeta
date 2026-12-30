import type { FreshnessPolicy } from "@/modules/finance/freshness";

/**
 * DEMO CONFIGURATION (synthetic data only).
 *
 * The demo clock is fixed so the dashboard and every test are reproducible. The freshness limits
 * below are clearly labelled demo thresholds (ADR-0008 amendment): real default ages are set by the
 * owner per source type before any real data is used. All limits are in whole days.
 */
export const DEMO_NOW = "2026-12-02T10:00:00+05:30";

export const DEMO_FRESHNESS_POLICY: FreshnessPolicy = {
  bank_balance: 3,
  card_ledger: 3,
  card_statement: 35,
  schedule: 35,
  setting: 90,
  mf_valuation: 40,
  loan_balance: 35,
  manual_balance: 30,
  goal_review: 30,
  market_price: 3,
};

export const DEMO_THRESHOLD_NOTE =
  "Demo thresholds: fixed maximum ages used only for this synthetic demonstration. Real limits are chosen by the owner.";
