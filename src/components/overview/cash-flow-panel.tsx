import { StatusBadge } from "@/components/ui/status-badge";
import type { MonthSummary } from "@/modules/finance/cash-flow";
import { CashFlowChart } from "./cash-flow-chart";
import { MoneyText, Panel, TableRegion } from "./parts";

export function CashFlowPanel({ months }: { months: MonthSummary[] }) {
  const duplicates = months.reduce((n, m) => n + m.unresolvedDuplicates, 0);
  return (
    <Panel id="cashflow" title="Monthly income and expenses">
      <CashFlowChart
        rows={months.map((m) => ({
          month: m.month,
          income: m.income.toJSON(),
          expenses: m.netExpenses.toJSON(),
          net: m.net.toJSON(),
        }))}
      />
      <details className="mt-1">
        <summary className="py-1 font-medium">Monthly figures and calculation</summary>
        <p className="mb-1 text-muted">
          Amounts in rupees. Refunds reduce spending. Transfers and card bill payments are excluded.
        </p>
        <TableRegion label="Income and expenses by month">
          <table className="w-full min-w-[22rem] text-left">
            <caption className="sr-only">Income, expenses and net by month in rupees</caption>
            <thead className="bg-sunken text-caption text-muted">
              <tr>
                <th scope="col" className="px-1.5 py-1 font-medium">
                  Month
                </th>
                <th scope="col" className="px-1.5 py-1 text-right font-medium">
                  Income
                </th>
                <th scope="col" className="px-1.5 py-1 text-right font-medium">
                  Expenses
                </th>
                <th scope="col" className="px-1.5 py-1 text-right font-medium">
                  Net
                </th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.month} className="border-t border-line">
                  <th scope="row" className="px-1.5 py-1 font-medium">
                    {m.label}
                    {m.isPartial && (
                      <span className="block text-caption font-normal text-muted">to date</span>
                    )}
                  </th>
                  <td className="px-1.5 py-1 text-right">
                    <MoneyText value={m.income} />
                  </td>
                  <td className="px-1.5 py-1 text-right">
                    <MoneyText value={m.netExpenses} />
                  </td>
                  <td className="px-1.5 py-1 text-right font-medium">
                    <MoneyText value={m.net} sign="always" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableRegion>
      </details>
      {duplicates > 0 && (
        <p className="mt-1 flex flex-wrap items-center gap-1 text-caption text-muted">
          <StatusBadge status="info" label="Unresolved duplicates" />
          {duplicates} possible duplicate(s) counted pending review.
        </p>
      )}
    </Panel>
  );
}
