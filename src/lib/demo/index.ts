import { loadDataset, type Dataset, type RawDataset } from "@/modules/finance/schema";
import { DEMO_FRESHNESS_POLICY, DEMO_NOW } from "./config";
import { rawDemoDataset } from "./raw-dataset";

export { DEMO_FRESHNESS_POLICY, DEMO_NOW, DEMO_THRESHOLD_NOTE } from "./config";
export { rawDemoDataset } from "./raw-dataset";

export type DemoVariant = "issues" | "fresh";
export const DEMO_VARIANTS: readonly DemoVariant[] = ["issues", "fresh"];

export function parseDemoVariant(value: string | string[] | undefined): DemoVariant {
  const first = Array.isArray(value) ? value[0] : value;
  return first === "fresh" ? "fresh" : "issues";
}

export function buildFreshRaw(raw: RawDataset = rawDemoDataset) {
  return structuredClone(raw);
}
export function getDemoDataset(variant: DemoVariant = "issues"): Dataset {
  return loadDataset(variant === "fresh" ? buildFreshRaw() : rawDemoDataset);
}

export const demoContext = {
  now: DEMO_NOW,
  policy: DEMO_FRESHNESS_POLICY,
} as const;
