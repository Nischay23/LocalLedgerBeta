import { Allocation } from "./overview/allocation";
import { Planner, Protection } from "./planning-panel";
import { planning } from "@/modules/planning/plan";
import { PortfolioPanel } from "./portfolio";
import { portfolio } from "@/modules/portfolio/engine";
import { CalendarDays, ShieldCheck, CircleHelp, Wallet, ArrowRight } from "lucide-react";
import { demoContext, getDemoDataset } from "@/lib/demo";
import { getNavItem } from "@/lib/navigation";
import { buildOverview } from "@/modules/finance/overview";
import { formatDate, formatInstantIST } from "@/lib/dates";
import { Money, formatMoney } from "@/lib/money";
import { PageHeader } from "./shell/page-header";
import { ButtonLink } from "./ui/button-link";
import { CashFlowPanel } from "./overview/cash-flow-panel";
import { GoalsPanel } from "./overview/goals-panel";
import { ObligationsPanel } from "./overview/obligations-panel";
import { AvailableToSpendPanel } from "./overview/available-to-spend-panel";
import { Contours } from "./ui/art";

const descriptions = {
  plan: "See what’s coming due and what you can spend before payday.",
  goals: "Track saved amounts and the monthly contribution each target needs.",
  portfolio: "Investment values and reported holdings at the demo date.",
  protection: "Premium deadlines and details to check in your policy.",
};
function Metric({ label, value, note }: { label: string; value: Money; note: string }) {
  return (
    <div className="metric-card glass-panel rounded-lg p-3">
      <Contours />
      <p className="flex items-center gap-1 text-muted">
        <Wallet size={18} aria-hidden />
        {label}
      </p>
      <p className="my-1 text-display tabular-nums">{formatMoney(value)}</p>
      <p className="text-caption text-muted">{note}</p>
    </div>
  );
}
export function FinanceSection({ id }: { id: keyof typeof descriptions }) {
  const dataset = getDemoDataset();
  const o = buildOverview({ ...demoContext, dataset });
  const assets = o.netWorth.lines.filter((l) =>
    ["mutual_fund", "staff_equity", "deposit"].includes(l.accountKind),
  );
  const priced = assets.flatMap((l) => (l.value ? [l.value] : []));
  const premium = dataset.obligations.filter(
    (b) => b.kind === "insurance" && b.status === "unpaid",
  );
  const today = formatInstantIST(o.asOf);
  return (
    <>
      <PageHeader
        title={getNavItem(id).label}
        description={descriptions[id]}
        eyebrow={"Demo · " + today}
      />
      <div className="detail-grid">
        {id === "plan" && (
          <>
            <Planner plan={planning(dataset).plan} />
            <AvailableToSpendPanel result={o.availableToSpend} />
            <ObligationsPanel obligations={o.obligations} contributions={o.contributions} />
            <div className="wide">
              <CashFlowPanel months={o.monthly} />
            </div>
            <ButtonLink href="/jarvis">
              Check a purchase <ArrowRight size={16} aria-hidden />
            </ButtonLink>
          </>
        )}
        {id === "goals" && (
          <>
            <Metric
              label="Allocated to goals"
              value={Money.sum(o.goals.map((g) => g.goal.allocated))}
              note={o.goals.length + " goals · Check review dates before changing your plan."}
            />
            <Metric
              label="Remaining target"
              value={Money.sum(o.goals.map((g) => g.remaining))}
              note="Combined funding gaps before any future returns."
            />
            <div className="wide">
              <GoalsPanel goals={o.goals} />
            </div>
          </>
        )}
        {id === "portfolio" && (
          <>
            <Metric
              label="Reported investment value"
              value={Money.sum(priced)}
              note={
                priced.length +
                " of " +
                assets.length +
                " holdings valued · Check missing or stale inputs below."
              }
            />
            <section className="glass-panel rounded-lg p-3">
              <h2 className="text-title">Investment schedule</h2>
              {dataset.plannedContributions
                .filter((c) => c.kind === "sip")
                .map((c) => (
                  <p key={c.id} className="mt-1">
                    <strong>
                      {c.name} · {formatMoney(c.amount)}
                    </strong>
                    <br />
                    {formatDate(c.dueDate)} · {c.status}
                  </p>
                ))}
              <p className="mt-1 text-caption text-muted">
                Planned contributions are excluded from reported balances.
              </p>
            </section>
            <PortfolioPanel report={portfolio(dataset).portfolio} />
            <Allocation
              assets={o.netWorth.lines.flatMap((l) =>
                l.side === "asset" && l.value && l.value.amountMinor > 0n
                  ? [{ name: l.name, value: l.value.toJSON(), freshness: l.freshness.status }]
                  : [],
              )}
            />
            <section className="glass-panel wide rounded-lg p-3">
              <h2 className="text-title">Holdings</h2>
              {assets.map((l) => (
                <details key={l.accountId} className="mt-2 border-t border-line pt-2">
                  <summary>
                    {l.name} · <strong>{l.value ? formatMoney(l.value) : "Unpriced"}</strong> ·{" "}
                    {l.freshness.status}
                  </summary>
                  <p>
                    {l.sourceLabel} ·{" "}
                    {l.observedAt ? formatInstantIST(l.observedAt) : "Date unavailable"}
                  </p>
                  <p className="text-muted">{l.note}</p>
                </details>
              ))}
            </section>
          </>
        )}
        {id === "protection" && (
          <>
            <Protection plan={planning(dataset).plan} />
            <section className="glass-panel metric-card rounded-lg p-3">
              <Contours />
              <ShieldCheck aria-hidden className="tile-icon mb-2" size={32} />
              <h2 className="text-title">Premium schedule</h2>
              {!premium.length && <p>No unpaid premiums recorded.</p>}
              {premium.map((p) => (
                <div className="mt-2" key={p.id}>
                  <p>
                    {p.name} · {p.status}
                  </p>
                  <p className="my-1 text-display">{formatMoney(p.amount)}</p>
                  <p className="flex items-center gap-1">
                    <CalendarDays size={16} aria-hidden />
                    Due {formatDate(p.dueDate)}
                  </p>
                  <p className="mt-1 text-caption text-muted">
                    {p.source.label} · {formatInstantIST(p.confirmedAt)}
                  </p>
                </div>
              ))}
            </section>
            <section className="glass-panel space-y-2 rounded-lg p-3">
              <CircleHelp aria-hidden className="tile-icon" size={32} />
              <h2 className="text-title">Coverage unverified</h2>
              <p>A scheduled premium alone cannot confirm active coverage.</p>
              <p className="text-muted">
                Policy limits, exclusions, beneficiaries and renewal terms are missing from this
                demo.
              </p>
              <ButtonLink href="/documents" variant="secondary">
                Explore the vault <ArrowRight aria-hidden size={16} />
              </ButtonLink>
            </section>
          </>
        )}
      </div>
    </>
  );
}
