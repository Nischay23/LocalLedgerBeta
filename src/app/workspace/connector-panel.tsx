import type { Portfolio } from "@/modules/portfolio/engine";
import { useState } from "react";
import { Cable, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { registry, terms, type Command } from "@/modules/connectors/contracts";
import type { ConnectorView } from "@/server/connectors";
import { formatDate, formatInstantIST } from "@/lib/dates";

const when = (time: number | null) =>
  time === null ? "—" : formatInstantIST(new Date(time).toISOString());
type Props = {
  portfolio: Portfolio;
  data: ConnectorView;
  busy: boolean;
  run: (request: Command) => Promise<unknown>;
};
export function ConnectorPanel({ portfolio, data, busy, run }: Props) {
  return (
    <section
      id="connections"
      aria-labelledby="connections-title"
      className="glass-panel wide min-w-0 space-y-2 rounded-lg p-2 sm:p-3"
    >
      <h2 id="connections-title" className="flex items-center gap-1 text-heading font-semibold">
        <Cable aria-hidden /> Connector sandbox
      </h2>
      <p>
        Scheduled reads use local fixtures. Only reviewed mappings affect your portfolio. No
        external requests.{" "}
        <a className="underline" href="#imports">
          Use statement imports
        </a>
      </p>
      <div role="status" className="space-y-1 text-caption">
        {data.audit[0] && (
          <p>
            Latest activity · {registry[data.audit[0].provider].label} {data.audit[0].kind} ·{" "}
            {when(data.audit[0].at)}
          </p>
        )}
        {data.items.map(({ provider, state }) =>
          state?.expiring ? (
            <p key={provider}>Renew {registry[provider].label} soon to keep checks running.</p>
          ) : null,
        )}
      </div>
      <div className="grid gap-2 lg:grid-cols-2">
        {data.items.map((item) => (
          <Source
            key={item.provider + data.revision}
            {...{ portfolio, item, busy, run, revision: data.revision }}
          />
        ))}
      </div>
      <details>
        <summary className="cursor-pointer py-1">
          Activity · {data.audit.length} recent events
        </summary>
        {!data.audit.length && <p>No permissions granted yet.</p>}
        <ol className="max-h-64 overflow-auto">
          {data.audit.map((e, i) => (
            <li key={i}>
              {registry[e.provider].label} · {e.kind} · {e.scope} · {when(e.at)}
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
function Source({
  portfolio,
  item,
  busy,
  run,
  revision,
}: Omit<Props, "data"> & { item: ConnectorView["items"][number]; revision: number }) {
  const { provider, state } = item;
  const { label, purpose, scope } = registry[provider];
  const [consent, setConsent] = useState(false);
  const [hours, setHours] = useState<1 | 6 | 24>(state?.hours ?? 24);
  const mapping = portfolio.mappings[provider];
  const target = provider === "brokerCsv" ? "INEQ" : "a_fund";
  const blocked = portfolio.events.some(
    (e) =>
      e.symbol === target &&
      (target === "INEQ" || (e.kind === "price" && e.date >= (state?.snapshot?.asOf ?? ""))),
  );
  const act = (action: Command["action"]) => run({ op: "connector", provider, revision, action });
  return (
    <article
      aria-label={label + " sandbox"}
      className="min-w-0 space-y-2 rounded-lg border border-line bg-surface p-2"
    >
      <h3 className="font-semibold">
        {label} · {state ? (state.error ? "Needs attention" : "Connected") : "Disconnected"}
      </h3>
      <p>
        {purpose} · {scope}
      </p>
      {mapping && (
        <div className="space-y-1 rounded-md bg-sunken p-2">
          <p>
            Mapped · {mapping.id} → {target} · {formatDate(mapping.asOf)}
          </p>
          <p>Checked · {when(mapping.checked)}</p>
          <Button
            variant="secondary"
            disabled={busy || (provider === "brokerCsv" && blocked)}
            onClick={() => {
              if (window.confirm("Remove this reviewed mapping and recalculate your portfolio?"))
                act({ kind: "unmap", target, portfolioRevision: portfolio.revision });
            }}
          >
            Remove {label} mapping
          </Button>
          {provider === "brokerCsv" && blocked && <p>Undo dependent equity quotes first.</p>}
        </div>
      )}
      {state && (
        <>
          <div role="status" className="space-y-1">
            {state.error && (
              <p>
                {state.error} · {state.due ? "Retry pending" : "Paused. Refresh to retry."}
              </p>
            )}
            <p>
              {state.scheduled
                ? "Background checks every " + state.hours + "h"
                : "Renew to allow background checks"}
            </p>
            <p>Last attempt · {when(state.attempted)}</p>
            <p>Last success · {when(state.checked)}</p>
            <p>
              {state.snapshot ? "Source · " + formatDate(state.snapshot.asOf) : "No snapshot"}
              {state.stale ? " · Stale or unavailable" : ""}
            </p>
            {state.snapshot?.rows.map((row) => (
              <p className="font-medium" key={row.id}>
                {row.id} · {row.units === null ? "NAV" : row.units + " units · Average cost"} ₹
                {row.rupees}
              </p>
            ))}
            <p>Next eligible check · {when(state.due)}</p>
            <p>Access ends · {when(state.expires)}</p>
          </div>
          {!mapping && state.snapshot && state.scheduled && (
            <div className="space-y-1 rounded-md bg-sunken p-2">
              <p>
                {provider === "brokerCsv"
                  ? "DEMO-D → Demo River Industries · Opening cost only. Market price and purchase dates are unknown."
                  : "990001 → Demo Index Fund · Replace the valuation using existing units."}
              </p>
              <p>
                Applies to the 2 Dec 2026 demo portfolio. Reviewed records remain after disconnect.
              </p>
              {blocked ? (
                <p>Review overlapping activity before mapping.</p>
              ) : (
                <Button
                  disabled={busy || !!state.error}
                  variant="secondary"
                  onClick={() =>
                    act({ kind: "map", target, portfolioRevision: portfolio.revision })
                  }
                >
                  Apply {label} mapping
                </Button>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-1">
            <Button
              disabled={busy || (!!state.error && state.due !== null)}
              onClick={() => act({ kind: "sync" })}
            >
              <RefreshCw size={16} aria-hidden />
              Refresh {label}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => act({ kind: "revoke" })}>
              Disconnect {label}
            </Button>
          </div>
        </>
      )}
      <div className="space-y-1">
        <label className="block">
          Check {label} every{" "}
          <select
            className="min-h-[44px] rounded-md border border-line bg-canvas px-1"
            value={hours}
            disabled={busy}
            onChange={(e) => {
              setHours(Number(e.target.value) as 1 | 6 | 24);
              setConsent(false);
            }}
          >
            {[1, 6, 24].map((h) => (
              <option key={h} value={h}>
                {h} {h === 1 ? "hour" : "hours"}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-h-[44px] items-center gap-1">
          <input
            type="checkbox"
            disabled={busy}
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          Allow {label} sandbox reads for seven days, in the background and on demand. Disconnect
          clears access and previews. Mappings and activity stay saved.
        </label>
        <Button
          disabled={busy || !consent}
          onClick={() =>
            act({ kind: state ? "renew" : "grant", hours, terms, scope, consent: true })
          }
        >
          {state ? "Renew" : "Connect"} {label} sandbox
        </Button>
      </div>
    </article>
  );
}
