import { formatInstantIST } from "@/lib/dates";
import { StatusBadge } from "@/components/ui/status-badge";
import type { DataQualityReport } from "@/modules/finance/data-quality";
import { CompletenessBadge, Panel, TableRegion } from "./parts";
import { CONNECTION_LABEL, SOURCE_STATE_BADGE } from "./text";

export function DataQualityPanel({
  report,
  thresholdNote,
  clockNote,
}: {
  report: DataQualityReport;
  thresholdNote: string;
  clockNote: string;
}) {
  return (
    <Panel id="quality" title="Data freshness and coverage">
      <div className="mb-1 flex flex-wrap items-center gap-1">
        <CompletenessBadge status={report.status} />
        <p className="text-muted">
          {report.coverage.freshSources} of {report.coverage.totalSources} sources fresh &middot;{" "}
          {report.coverage.valuedAccounts} of {report.coverage.totalAccounts} accounts have a usable
          value
        </p>
      </div>
      <TableRegion label="Data sources">
        <table className="w-full min-w-[34rem] text-left">
          <caption className="sr-only">
            Each data source with connection type, last update and status
          </caption>
          <thead className="bg-sunken text-caption text-muted">
            <tr>
              <th scope="col" className="px-1.5 py-1 font-medium">
                Source
              </th>
              <th scope="col" className="px-1.5 py-1 font-medium">
                Connection
              </th>
              <th scope="col" className="px-1.5 py-1 font-medium">
                Last updated
              </th>
              <th scope="col" className="px-1.5 py-1 font-medium">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {report.sources.map((s) => {
              const badge = SOURCE_STATE_BADGE[s.state];
              return (
                <tr key={s.id} className="border-t border-line align-top">
                  <th scope="row" className="px-1.5 py-1 font-medium">
                    {s.name}
                    {s.note && (
                      <span className="block text-caption font-normal text-muted">{s.note}</span>
                    )}
                  </th>
                  <td className="px-1.5 py-1">{CONNECTION_LABEL[s.connectionState]}</td>
                  <td className="px-1.5 py-1 text-caption">
                    {s.lastSyncedAt ? formatInstantIST(s.lastSyncedAt) : "Never"}
                    {s.ageDays !== null && (
                      <span className="block text-muted">{s.ageDays} day(s) ago</span>
                    )}
                  </td>
                  <td className="px-1.5 py-1">
                    <StatusBadge status={badge.status} label={badge.label} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableRegion>
      <p className="mt-1 text-caption text-muted">
        {report.unresolvedDuplicates > 0
          ? `${report.unresolvedDuplicates} possible duplicate transaction(s) await manual review and are counted conservatively. `
          : "No duplicates await review. "}
        {thresholdNote} {clockNote}
      </p>
    </Panel>
  );
}
