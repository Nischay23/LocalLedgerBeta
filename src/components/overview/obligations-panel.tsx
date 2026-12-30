import { formatDate } from "@/lib/dates";
import { StatusBadge } from "@/components/ui/status-badge";
import type { UpcomingContribution, UpcomingObligations } from "@/modules/finance/obligations";
import { MoneyText, Panel } from "./parts";
import { dueText } from "./text";

export function ObligationsPanel({
  obligations,
  contributions,
}: {
  obligations: UpcomingObligations;
  contributions: UpcomingContribution[];
}) {
  return (
    <Panel id="obligations" title="Upcoming obligations">
      <p className="mb-1 text-muted">Next {obligations.windowDays} days · Includes overdue bills</p>
      {obligations.items.length === 0 ? (
        <p>Nothing is due in this window.</p>
      ) : (
        <ul className="divide-y divide-line">
          {obligations.items.map((item) => (
            <li key={item.id} className="bill-row">
              <span className="bill-date" aria-hidden="true">
                {item.dueDate.slice(-2)}
                <small>{formatDate(item.dueDate).split(" ")[1]}</small>
              </span>
              <div>
                <p className="font-medium">{item.name}</p>
                <p className="text-caption text-muted">
                  {formatDate(item.dueDate)} &middot; {dueText(item.daysUntilDue)}
                  {item.minimumDue && (
                    <>
                      {" "}
                      &middot; minimum due <MoneyText value={item.minimumDue} />
                    </>
                  )}
                </p>
                <p className="mt-0.5 flex flex-wrap gap-0.5">
                  {item.overdue && <StatusBadge status="danger" label="Overdue" />}
                  {item.kind === "card_statement" && (
                    <StatusBadge status="info" label="Card statement" />
                  )}
                  {!item.withinHorizon && (
                    <StatusBadge status="neutral" label="After next payday" />
                  )}
                </p>
              </div>
              <p className="font-semibold">
                <MoneyText value={item.amount} />
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 flex justify-between border-t border-line pt-1 font-semibold">
        <span>Total in window</span>
        <MoneyText value={obligations.total} />
      </p>

      <details>
        <summary className="mt-1 py-1 font-medium">Planned savings and investments</summary>
        <h3 className="sr-only mt-2 mb-0.5 font-semibold">Planned savings and investments</h3>
        {contributions.length === 0 ? (
          <p className="text-muted">None planned in this window.</p>
        ) : (
          <ul className="divide-y divide-line">
            {contributions.map((c) => (
              <li key={c.id} className="flex flex-wrap justify-between gap-1 py-1">
                <span>
                  {c.name}
                  <span className="block text-caption text-muted">
                    {formatDate(c.dueDate)} &middot; {dueText(c.daysUntilDue)}
                  </span>
                </span>
                <MoneyText value={c.amount} className="font-semibold" />
              </li>
            ))}
          </ul>
        )}
      </details>
    </Panel>
  );
}
