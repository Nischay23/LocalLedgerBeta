import {
  buildFreshRaw,
  DEMO_FRESHNESS_POLICY,
  DEMO_NOW,
  rawDemoDataset,
  type DemoVariant,
} from "@/lib/demo";
import { Money } from "@/lib/money";
import type { FinanceContext } from "./context";
import { loadDataset, type RawDataset } from "./schema";

/** Test helper: whole rupees as Money. */
export const rupees = (n: number): Money => Money.fromMinor(BigInt(n) * 100n);

export function rawFor(variant: DemoVariant = "issues"): RawDataset {
  return structuredClone(variant === "fresh" ? buildFreshRaw() : rawDemoDataset);
}

export function ctxFrom(
  raw: RawDataset,
  overrides: Partial<Pick<FinanceContext, "now" | "policy">> = {},
): FinanceContext {
  return {
    dataset: loadDataset(raw),
    policy: overrides.policy ?? DEMO_FRESHNESS_POLICY,
    now: overrides.now ?? DEMO_NOW,
  };
}

export function ctxFor(variant: DemoVariant = "issues"): FinanceContext {
  return ctxFrom(rawFor(variant));
}

/** Test helper: builds a context from a demo variant after letting the caller edit the raw data. */
export function ctxWith(
  mutate: (raw: RawDataset) => void,
  variant: DemoVariant = "issues",
  overrides: Partial<Pick<FinanceContext, "now" | "policy">> = {},
): FinanceContext {
  const raw = rawFor(variant);
  mutate(raw);
  return ctxFrom(raw, overrides);
}

export const inrJson = (rupeesValue: number) => ({
  amount_minor: (BigInt(rupeesValue) * 100n).toString(),
  currency: "INR" as const,
});
