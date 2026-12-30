import { formatDate } from "@/lib/dates";
import { StatusBadge } from "@/components/ui/status-badge";
import type { AvailableToSpendResult } from "@/modules/finance/safe-to-spend";
import { AsOf, CompletenessBadge, FreshnessBadge, MoneyText, Panel, TableRegion } from "./parts";

export function AvailableToSpendPanel({ result }: { result: AvailableToSpendResult }) {
  const incomplete = result.status === "incomplete";
  const problems = result.issues.filter((i) => i.code !== "credit_ignored");
  return (
    <Panel id="available" title="Available to spend">
      <div className="flex flex-wrap items-center gap-1">
        <p className="text-display font-semibold">
          <MoneyText value={result.amount} />
        </p>
        <CompletenessBadge status={result.status} />
        {result.shortfall && <StatusBadge status="danger" label="Shortfall" />}
      </div>
      <p className="metric-note">{result.horizon.label}</p>
      <p className="mt-0.5">
        <AsOf instant={result.asOf}>oldest input used</AsOf>
      </p>

      {incomplete && (
        <p className="caution">I can&apos;t verify the full picture. Treat this as an estimate.</p>
      )}
      {result.shortfall && (
        <p className="mt-1 text-danger-fg">
          Committed amounts are higher than your cash for this horizon. Nothing has been changed;
          review the components below.
        </p>
      )}

      <details className="mt-1.5">
        <summary className="min-h-[44px] cursor-pointer py-1 font-medium">
          How this is calculated
        </summary>
        {problems.length > 0 && (
          <ul className="mb-1 list-disc pl-2 text-caption text-warning-fg">
            {problems.map((issue) => (
              <li key={issue.code + issue.subject}>{issue.message}</li>
            ))}
          </ul>
        )}
        <p className="mb-1 text-caption text-muted">{result.formula}</p>
        <TableRegion label="Available-to-spend components">
          <table className="w-full min-w-[34rem] text-left">
            <caption className="sr-only">
              Components of available-to-spend with amount, oldest input and freshness
            </caption>
            <thead className="bg-sunken text-caption text-muted">
              <tr>
                <th scope="col" className="px-1.5 py-1 font-medium">
                  Component
                </th>
                <th scope="col" className="px-1.5 py-1 font-medium">
                  Effect
                </th>
                <th scope="col" className="px-1.5 py-1 text-right font-medium">
                  Amount
                </th>
                <th scope="col" className="px-1.5 py-1 font-medium">
                  Freshness
                </th>
              </tr>
            </thead>
            <tbody>
              {result.components.map((c) => (
                <tr key={c.key} className="border-t border-line align-top">
                  <th scope="row" className="px-1.5 py-1 font-medium">
                    {c.label}
                    {c.note && (
                      <span className="block text-caption font-normal text-muted">{c.note}</span>
                    )}
                    {c.inputs.length > 0 && (
                      <ul className="mt-0.5 space-y-0.5 text-caption font-normal text-muted">
                        {c.inputs.map((i) => (
                          <li key={i.id}>
                            {i.label}: <MoneyText value={i.amount} />
                            {i.dueDate ? ` (due ${formatDate(i.dueDate)})` : ""} &middot;{" "}
                            {i.sourceLabel}
                          </li>
                        ))}
                      </ul>
                    )}
                  </th>
                  <td className="px-1.5 py-1">{c.sign === 1 ? "Add" : "Subtract"}</td>
                  <td className="px-1.5 py-1 text-right font-medium">
                    <MoneyText value={c.amount} />
                  </td>
                  <td className="px-1.5 py-1">
                    <FreshnessBadge status={c.freshness} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line bg-sunken font-semibold">
                <th scope="row" className="px-1.5 py-1">
                  Available to spend
                </th>
                <td className="px-1.5 py-1" />
                <td className="px-1.5 py-1 text-right">
                  <MoneyText value={result.amount} />
                </td>
                <td className="px-1.5 py-1">
                  <CompletenessBadge status={result.status} />
                </td>
              </tr>
            </tfoot>
          </table>
        </TableRegion>
      </details>
    </Panel>
  );
}
