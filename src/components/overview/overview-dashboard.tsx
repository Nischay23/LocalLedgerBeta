import { formatInstantIST } from "@/lib/dates";
import { DEMO_THRESHOLD_NOTE, demoContext, getDemoDataset, type DemoVariant } from "@/lib/demo";
import { buildOverview } from "@/modules/finance/overview";
import { AlertsPanel } from "./alerts-panel";
import { AvailableToSpendPanel } from "./available-to-spend-panel";
import { CashFlowPanel } from "./cash-flow-panel";
import { ChangesPanel } from "./changes-panel";
import { DataQualityPanel } from "./data-quality-panel";
import { DemoDataSwitcher } from "./demo-data-switcher";
import { GoalsPanel } from "./goals-panel";
import { NetWorthPanel } from "./net-worth-panel";
import { ObligationsPanel } from "./obligations-panel";

/**
 * The Overview dashboard. Every figure comes from the deterministic finance services
 * (src/modules/finance) applied to a typed synthetic dataset; the UI only formats and labels.
 */
export function OverviewDashboard({
  variant,
  showSwitcher = true,
}: {
  variant: DemoVariant;
  showSwitcher?: boolean;
}) {
  const overview = buildOverview({ dataset: getDemoDataset(variant), ...demoContext });
  const clockNote = `Demo clock: ${formatInstantIST(overview.asOf)} (fixed so the demonstration is reproducible).`;
  return (
    <div className="overview">
      {showSwitcher && <DemoDataSwitcher current={variant} />}
      <div className="dashboard-grid">
        <AvailableToSpendPanel result={overview.availableToSpend} />
        <NetWorthPanel result={overview.netWorth} />
        <CashFlowPanel months={overview.monthly} />
        <ObligationsPanel
          obligations={overview.obligations}
          contributions={overview.contributions}
        />
        <AlertsPanel alerts={overview.alerts} />
        <GoalsPanel goals={overview.goals} />
        <ChangesPanel changes={overview.changes} />
        <div className="min-w-0 lg:col-span-2">
          <DataQualityPanel
            report={overview.dataQuality}
            thresholdNote={DEMO_THRESHOLD_NOTE}
            clockNote={clockNote}
          />
        </div>
      </div>
    </div>
  );
}
