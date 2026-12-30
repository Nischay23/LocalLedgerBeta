import type { NetWorthResult } from "@/modules/finance/net-worth";
import { AsOf, CompletenessBadge, FreshnessBadge, MoneyText, Panel, TableRegion } from "./parts";

export function NetWorthPanel({ result }: { result: NetWorthResult }) {
  return (
    <Panel id="networth" title="Net worth">
      <div className="flex flex-wrap items-center gap-1">
        <p className="text-display font-semibold">
          <MoneyText value={result.netWorth} />
        </p>
        <CompletenessBadge status={result.status} />
      </div>
      <dl className="mt-1 grid grid-cols-2 gap-1">
        <div>
          <dt className="text-caption text-muted">Assets counted</dt>
          <dd className="font-medium">
            <MoneyText value={result.assets} />
          </dd>
        </div>
        <div>
          <dt className="text-caption text-muted">Liabilities counted</dt>
          <dd className="font-medium">
            <MoneyText value={result.liabilities} />
          </dd>
        </div>
      </dl>
      <p className="mt-0.5 text-caption text-muted">
        {result.coverage.counted} of {result.coverage.total} accounts ·{" "}
        <AsOf instant={result.asOf}>oldest value</AsOf>
      </p>
      {result.status === "incomplete" && (
        <p className="caution">Some values are outdated or excluded.</p>
      )}
      <details className="mt-1.5">
        <summary className="min-h-[44px] cursor-pointer py-1 font-medium">
          Accounts, sources and freshness
        </summary>
        <p className="text-caption text-muted">Credit limits are excluded from assets.</p>
        <TableRegion label="Net worth by account">
          <table className="w-full min-w-[40rem] text-left">
            <caption className="sr-only">
              Each account with side, value, as-of date, freshness and source
            </caption>
            <thead className="bg-sunken text-caption text-muted">
              <tr>
                <th scope="col" className="px-1.5 py-1 font-medium">
                  Account
                </th>
                <th scope="col" className="px-1.5 py-1 font-medium">
                  Side
                </th>
                <th scope="col" className="px-1.5 py-1 text-right font-medium">
                  Value
                </th>
                <th scope="col" className="px-1.5 py-1 font-medium">
                  As of
                </th>
                <th scope="col" className="px-1.5 py-1 font-medium">
                  Freshness
                </th>
              </tr>
            </thead>
            <tbody>
              {result.lines.map((l) => (
                <tr key={l.accountId} className="border-t border-line align-top">
                  <th scope="row" className="px-1.5 py-1 font-medium">
                    {l.name}
                    <span className="block text-caption font-normal text-muted">
                      {l.sourceLabel}
                      {l.basis === "cas_reported" ? " (statement-reported)" : ""}
                    </span>
                    {l.note && (
                      <span className="block text-caption font-normal text-muted">{l.note}</span>
                    )}
                  </th>
                  <td className="px-1.5 py-1">{l.side === "asset" ? "Asset" : "Liability"}</td>
                  <td className="px-1.5 py-1 text-right font-medium">
                    {l.value && l.counted ? <MoneyText value={l.value} /> : "Excluded"}
                  </td>
                  <td className="px-1.5 py-1 text-caption">
                    <AsOf instant={l.observedAt} />
                  </td>
                  <td className="px-1.5 py-1">
                    <FreshnessBadge status={l.freshness.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableRegion>
        <p className="mt-1 text-caption text-muted">{result.formula}</p>
      </details>
    </Panel>
  );
}
