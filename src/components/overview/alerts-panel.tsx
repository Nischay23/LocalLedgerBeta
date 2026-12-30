import Link from "next/link";
import { StatusBadge } from "@/components/ui/status-badge";
import type { Alert } from "@/modules/finance/alerts";
import { Panel } from "./parts";
import { SEVERITY_BADGE } from "./text";

export function AlertsPanel({ alerts }: { alerts: Alert[] }) {
  return (
    <Panel id="alerts" title="Alerts">
      {alerts.length === 0 ? (
        <p>No alerts. Everything shown is current.</p>
      ) : (
        <ul className="space-y-1.5">
          {alerts.map((a) => {
            const badge = SEVERITY_BADGE[a.severity];
            return (
              <li key={a.id} className="rounded-md border border-line p-1.5">
                <StatusBadge status={badge.status} label={badge.label} />
                <p className="mt-0.5 font-medium">{a.title}</p>
                <details>
                  <summary className="min-h-[44px] cursor-pointer py-1 text-caption">
                    Why am I seeing this?
                  </summary>
                  <p className="text-caption text-muted">{a.why}</p>
                  <dl className="mt-0.5 text-caption text-muted">
                    {Object.entries(a.values).map(([key, value]) => (
                      <div key={key} className="flex gap-0.5">
                        <dt className="font-medium">{key}:</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-0.5 text-caption text-muted">
                    Rule {a.ruleId} (version {a.ruleVersion}). Muting and thresholds arrive with
                    notifications in a later phase.
                  </p>
                </details>
                <Link
                  href={a.link}
                  aria-label={`Open related screen for: ${a.title}`}
                  className="inline-flex min-h-[44px] items-center text-caption font-medium underline underline-offset-4"
                >
                  Open related screen
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
