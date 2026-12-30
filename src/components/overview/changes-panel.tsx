import { formatInstantIST } from "@/lib/dates";
import type { RecentChange } from "@/modules/finance/changes";
import { MoneyText, Panel } from "./parts";

export function ChangesPanel({ changes }: { changes: RecentChange[] }) {
  return (
    <Panel id="changes" title="What changed">
      <p className="mb-1 text-muted">
        Movements between each account&apos;s latest two observations in the last 30 days.
      </p>
      {changes.length === 0 ? (
        <p>No recent changes to show.</p>
      ) : (
        <ul className="divide-y divide-line">
          {changes.map((c) => (
            <li key={c.accountId} className="py-1">
              <p className="font-medium">
                {c.name} {c.delta.isNegative() ? "decreased" : "increased"} by{" "}
                <MoneyText value={c.delta.abs()} />
              </p>
              <p className="text-caption text-muted">
                <MoneyText value={c.from} /> to <MoneyText value={c.to} />. Effect on net worth:{" "}
                <MoneyText value={c.netWorthEffect} sign="always" />
              </p>
              <p className="text-caption text-muted">
                {formatInstantIST(c.observedAt)} &middot; {c.sourceLabel}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
