import WorkspacePage from "@/app/workspace/client";
import { fixtureUI } from "@/server/fixture-ui";
import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { StatusBadge, type Status } from "@/components/ui/status-badge";
import { formatMoney, Money } from "@/lib/money";

// Every amount on this page is a synthetic sample, stored as paise strings (ADR-0008).
const sampleRows: ReadonlyArray<{ label: string; money: Money; note: string }> = [
  { label: "Sample balance", money: Money.fromMinor("12345600"), note: "Indian grouping" },
  { label: "Sample refund", money: Money.fromMinor("-250050"), note: "Negative amount" },
  {
    label: "Beyond 2^53 paise",
    money: Money.fromMinor("9007199254740993"),
    note: "Exact bigint arithmetic",
  },
  {
    label: "5% of \u20B910.10",
    money: Money.fromMinor("1010").mulRatio(5n, 100n),
    note: "50.5 paise rounds half-up to 51",
  },
];

const split = Money.fromMinor("100000").splitEqual(3);

const badges: ReadonlyArray<{ status: Status; label: string }> = [
  { status: "success", label: "Fresh" },
  { status: "warning", label: "Stale" },
  { status: "danger", label: "Error" },
  { status: "info", label: "Manual import" },
  { status: "neutral", label: "Disconnected" },
];

export const metadata: Metadata = { title: "Design preview" };

export default function DesignPreview() {
  if (!fixtureUI()) return <WorkspacePage />;
  return (
    <div>
      <header className="mb-3 glass-panel rounded-lg p-3">
        <p className="text-caption text-muted">Interface library</p>
        <h1 className="text-display font-semibold">Design preview</h1>
        <p className="mt-1 text-lead text-muted">
          Theme colors, financial typography and interaction states with synthetic samples.
        </p>
      </header>

      <section aria-labelledby="money-heading" className="mb-4">
        <h2 id="money-heading" className="mb-1 text-title font-semibold">
          Money library (synthetic samples)
        </h2>
        <div
          className="overflow-x-auto rounded-lg border border-line bg-surface"
          role="region"
          aria-label="Money formatting samples"
          tabIndex={0}
        >
          <table className="w-full text-left">
            <caption className="sr-only">Synthetic amounts as stored and as displayed</caption>
            <thead className="bg-sunken text-caption text-muted">
              <tr>
                <th scope="col" className="px-2 py-1 font-medium">
                  Sample
                </th>
                <th scope="col" className="px-2 py-1 font-medium">
                  Stored (paise string)
                </th>
                <th scope="col" className="px-2 py-1 text-right font-medium">
                  Displayed
                </th>
              </tr>
            </thead>
            <tbody>
              {sampleRows.map((row) => (
                <tr key={row.label} className="border-t border-line">
                  <th scope="row" className="px-2 py-1 font-medium">
                    {row.label}
                    <span className="block text-caption font-normal text-muted">{row.note}</span>
                  </th>
                  <td className="px-2 py-1 font-mono text-caption">
                    {row.money.toJSON().amount_minor}
                  </td>
                  <td className="px-2 py-1 text-right font-medium tabular-nums">
                    {formatMoney(row.money)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-1 text-caption text-muted">
          Splitting {formatMoney(Money.fromMinor("100000"))} three ways with largest-remainder
          allocation gives{" "}
          <span className="font-medium tabular-nums text-fg">
            {split.map((part) => formatMoney(part)).join(" + ")}
          </span>
          , which sums exactly to the total.
        </p>
      </section>

      <section aria-labelledby="status-heading" className="glass-panel mb-3 rounded-lg p-3">
        <h2 id="status-heading" className="mb-1 text-title font-semibold">
          Status badges
        </h2>
        <ul className="flex flex-wrap gap-1">
          {badges.map((badge) => (
            <li key={badge.label}>
              <StatusBadge status={badge.status} label={badge.label} />
            </li>
          ))}
        </ul>
        <p className="mt-1 text-caption text-muted">
          Each status has its own icon and text label, so meaning never relies on colour alone.
        </p>
      </section>

      <section aria-labelledby="controls-heading" className="glass-panel rounded-lg p-3">
        <h2 id="controls-heading" className="mb-1 text-title font-semibold">
          Controls
        </h2>
        <div className="flex flex-wrap gap-1">
          <ButtonLink href="/">Overview</ButtonLink>
          <ButtonLink href="/jarvis" variant="secondary">
            Ask Assistant
          </ButtonLink>
          <ButtonLink href="/settings" variant="ghost">
            Settings
          </ButtonLink>
          <Button disabled>Disabled</Button>
        </div>
      </section>
    </div>
  );
}
