import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { FileSpreadsheet, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDate, istDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import {
  brokerChanges,
  brokerInput,
  brokerNames,
  brokerSum,
  checkBrokers,
  type BrokerInput,
} from "@/modules/finance/broker";
import { exact } from "@/modules/finance/cash-review";
import type { Plan } from "@/modules/planning/plan";
import type { readHoldings, Column } from "@/modules/finance/holdings-csv";
type Csv = typeof import("@/modules/finance/holdings-csv");
const labels: Record<Column, string> = {
  isin: "ISIN",
  name: "Security",
  units: "Quantity",
  price: "Closing price",
  value: "Market value",
};
function Positions({ report }: { report: BrokerInput }) {
  return (
    <ul className="broker-rows">
      {report.positions.map((p) => (
        <li key={p.isin}>
          <div>
            {p.name}
            <small>
              {p.isin} · {p.units} units{p.price ? " × ₹" + p.price : ""}
            </small>
          </div>
          <b>{formatMoney(exact(p.value))}</b>
        </li>
      ))}
    </ul>
  );
}
export function BrokerReview({
  plan,
  asOf,
  busy,
  run,
}: {
  plan: Plan;
  asOf: string;
  busy: boolean;
  run: (cmd: { op: string; [key: string]: unknown }) => Promise<unknown>;
}) {
  const [file, setFile] = useState<{ csv: Csv; data: ReturnType<typeof readHoldings> }>();
  const [draft, setDraft] = useState<BrokerInput>();
  const [error, setError] = useState("");
  const [remove, setRemove] = useState("");
  const [verified, setVerified] = useState(false);
  const [status, setStatus] = useState("");
  const query = useSearchParams();
  const [opened, setOpened] = useState(query.get("import") === "holdings");
  const [updating, setUpdating] = useState(false);
  const [revision, setRevision] = useState(plan.revision);
  const [alias, setAlias] = useState("");
  const [provider, setProvider] = useState<BrokerInput["provider"]>("BrokerCSV");
  const today = istDate(asOf);
  const diff = draft ? brokerChanges(plan.brokers, draft) : undefined;
  const manual = plan.register.filter((row) => row.details.kind === "holding");
  function reset() {
    setFile(undefined);
    setDraft(undefined);
    setError("");
    setVerified(false);
    setStatus("");
    setRemove("");
  }
  function start(source: BrokerInput["provider"], name: string) {
    reset();
    setProvider(source);
    setUpdating(!!name);
    setAlias(name);
    setRevision(plan.revision);
    setOpened(true);
  }
  async function save(change: object) {
    const result = await run({ op: "planning", revision, change });
    if (!result) return;
    reset();
    setOpened(false);
    setStatus("Portfolio updated. Net worth recalculated.");
  }
  return (
    <section className="entry-form broker space-y-2" aria-label="Broker statements">
      <div className="wealth-heading">
        <h2>Broker accounts</h2>
        {!opened && (
          <Button disabled={busy} onClick={() => start("BrokerCSV", "")}>
            <FileSpreadsheet size={17} aria-hidden />
            Import holdings CSV
          </Button>
        )}
      </div>
      {status && <p role="status">{status}</p>}
      {!opened && !plan.brokers.length && (
        <div className="broker-empty">
          <h3>No broker holdings yet</h3>
          <p>
            Use the closing positions from BrokerCSV or another broker. Review the date, quantities
            and value before adding them to net worth.
          </p>
          <small>CSV · ISIN, name, quantity and price or value</small>
        </div>
      )}
      {!opened &&
        plan.brokers.map(({ report, id }) => (
          <details key={id}>
            <summary>
              <ChevronRight size={16} aria-hidden />
              <span>
                {report.provider} · {report.alias}
                <small>
                  {report.positions.length}{" "}
                  {report.positions.length === 1 ? "security" : "securities"} ·{" "}
                  {formatDate(report.asOf)}
                </small>
              </span>
              <b>{formatMoney(brokerSum(report))}</b>
            </summary>
            <Positions report={report} />
            <div className="flex flex-wrap gap-1">
              {remove !== id ? (
                <>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => start(report.provider, report.alias)}
                  >
                    Update from CSV
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      setRevision(plan.revision);
                      setRemove(id);
                    }}
                  >
                    Remove account
                  </Button>
                </>
              ) : (
                <>
                  <p>Remove this account from the portfolio and net worth?</p>
                  <Button variant="secondary" disabled={busy} onClick={() => setRemove("")}>
                    Keep account
                  </Button>
                  <Button
                    disabled={busy}
                    onClick={() => save({ type: "removeBroker", id, verified: true })}
                  >
                    Confirm removal
                  </Button>
                </>
              )}
            </div>
          </details>
        ))}
      {!opened && !plan.brokers.length && (
        <p className="text-muted">
          Bring in stocks and ETFs from a dated broker report. Cash, trades and open orders stay
          separate.
        </p>
      )}
      {opened && (
        <form
          autoComplete="off"
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            setError("");
            if (!file) return;
            const fields = new FormData(event.currentTarget);
            const mapped = file.csv.mapHoldings(file.data, file.data.mapping);
            if (!mapped.positions) return setError(mapped.error);
            const result = brokerInput.safeParse({
              provider,
              alias: alias.trim(),
              asOf: fields.get("date"),
              positions: mapped.positions,
            });
            if (!result.success || result.data.asOf > today)
              return setError("Check the account nickname and statement date.");
            const report = result.data;
            const { prior, repeated } = brokerChanges(plan.brokers, report);
            if (repeated) return setError("Already included. No balances changed.");
            if (prior && report.asOf < prior.report.asOf)
              return setError("A newer report is already included.");
            const conflict = checkBrokers(
              [
                ...plan.brokers.filter((b) => b !== prior),
                { id: prior?.id ?? "", confirmedAt: asOf, report },
              ],
              plan.register,
            );
            if (conflict) return setError(conflict);
            setVerified(false);
            setDraft(report);
          }}
        >
          <fieldset className="space-y-2" hidden={!!draft} disabled={!!draft || busy}>
            <p className="text-caption">
              Use a UTF-8 CSV with one header row and one row per Indian ISIN. Up to 200 positions,
              512 KiB. Only selected fields are saved. Exclude personal identifiers, credentials and
              unsettled trades.
            </p>
            <div className="broker-fields">
              <label>
                Broker
                <select
                  autoFocus={query.get("import") === "holdings" && !updating}
                  value={provider}
                  disabled={updating}
                  onChange={(e) => setProvider(e.target.value as typeof provider)}
                >
                  {brokerNames.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label>
                Account nickname
                <input
                  required
                  value={alias}
                  readOnly={updating}
                  maxLength={28}
                  onChange={(e) => setAlias(e.target.value)}
                  placeholder="Long term"
                />
              </label>
              <label>
                Holdings date
                <input name="date" type="date" required max={today} min="2000-01-01" />
              </label>
            </div>
            <label>
              Holdings CSV
              <input
                type="file"
                accept=".csv,text/csv"
                required
                onChange={async (e) => {
                  const input = e.currentTarget,
                    picked = input.files?.[0];
                  setFile(undefined);
                  setError("");
                  if (!picked) return;
                  try {
                    if (picked.size > 524288 || !picked.name.toLowerCase().endsWith(".csv"))
                      throw Error();
                    const csv = await import("@/modules/finance/holdings-csv");
                    const data = csv.readHoldings(await picked.arrayBuffer());
                    if (input.isConnected && input.files?.[0] === picked) setFile({ csv, data });
                  } catch {
                    if (input.isConnected && input.files?.[0] === picked)
                      setError(
                        "Could not read this CSV. Check size, UTF-8 encoding, unique headers and consistent columns.",
                      );
                  }
                }}
              />
            </label>
            {file && (
              <>
                <p>
                  Match {file.data.data.length} rows. Use closing prices in INR. Average purchase
                  cost is not a market price.
                </p>
                <div className="broker-fields">
                  {file.csv.columns.map((k) => (
                    <label key={k}>
                      {labels[k]}
                      <select
                        value={file.data.mapping[k]}
                        onChange={(e) =>
                          setFile({
                            ...file,
                            data: {
                              ...file.data,
                              mapping: { ...file.data.mapping, [k]: Number(e.target.value) },
                            },
                          })
                        }
                      >
                        <option value="-1">
                          {k === "price" || k === "value" ? "Not supplied" : "Choose column"}
                        </option>
                        {file.data.headers.map((name, i) => (
                          <option value={i} key={i}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </>
            )}
          </fieldset>
          {error && <p role="alert">{error}</p>}
          {draft && diff ? (
            <div className="space-y-2" aria-live="polite">
              <div className="wealth-heading">
                <div>
                  {draft.provider} · {draft.alias}
                  <small>
                    {formatDate(draft.asOf)} · {draft.positions.length}{" "}
                    {draft.positions.length === 1 ? "position" : "positions"}
                  </small>
                </div>
                <b>{formatMoney(brokerSum(draft))}</b>
              </div>
              {diff.prior && (
                <p>
                  This replaces the full {formatDate(diff.prior.report.asOf)} balance of{" "}
                  {formatMoney(brokerSum(diff.prior.report))}.
                </p>
              )}
              {!!diff.removed.length && (
                <p role="alert">
                  Removed by this update ·{" "}
                  {diff.removed.map((p) => p.name + " (" + p.isin + ")").join(", ")}
                </p>
              )}
              {!!diff.shared.length && (
                <p role="alert">
                  Also held elsewhere · {diff.shared.map((p) => p.name).join(", ")}. Verify these
                  are separate units.
                </p>
              )}
              {!!manual.length && (
                <p>
                  Check against {manual.length} manual holdings. Exclude any position already
                  counted.
                </p>
              )}
              <Positions report={draft} />
              <label>
                <input
                  type="checkbox"
                  checked={verified}
                  onChange={(e) => setVerified(e.target.checked)}
                />{" "}
                I checked the date, amounts, removals and account. These are complete holdings and
                exclude duplicates.
              </label>
              <Button
                type="button"
                disabled={!verified || busy}
                onClick={() =>
                  save({
                    type: "broker",
                    report: draft,
                    verified: true,
                    separate: true,
                    replace: diff.prior?.id ?? null,
                    removed: diff.removed.map((p) => p.isin),
                  })
                }
              >
                Confirm holdings
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => setDraft(undefined)}
              >
                Edit mapping
              </Button>
            </div>
          ) : (
            <Button type="submit" disabled={!file || busy}>
              Preview holdings
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              reset();
              setOpened(false);
            }}
          >
            Cancel import
          </Button>
        </form>
      )}
    </section>
  );
}
