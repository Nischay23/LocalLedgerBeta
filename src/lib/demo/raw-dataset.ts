import type { RawDataset } from "@/modules/finance/schema";
export const rawDemoDataset: RawDataset = (() => {
  return {
    datasetId: "personal",
    label: "SYNTHETIC DEMO DATA",
    accounts: [],
    sources: [],
    snapshots: [],
    transactions: [],
    obligations: [],
    goals: [],
    categories: [],
    plannedContributions: [],
    cardStatements: [],
    unresolvedDuplicates: [],
    settings: {
      protectedBuffer: { amount_minor: "0", currency: "INR" },
      settingsConfirmedAt: "2026-12-02T10:00:00+05:30",
      nextPaydayDate: "2027-01-01",
      upcomingWindowDays: 30,
      cardDueSoonDays: 7,
    },
  };
})();
