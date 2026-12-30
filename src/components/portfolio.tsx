"use client";
import { formatDate, istDate } from "@/lib/dates";
import { useLayoutEffect, useRef, useState } from "react";
import { ChartNoAxesCombined, Undo2 } from "lucide-react";
import type { Portfolio } from "@/modules/portfolio/engine";
import {
  instruments,
  supported,
  symbols,
  today,
  type SymbolId,
  type Entry,
} from "@/modules/portfolio/book";
import { formatBasisPoints } from "@/modules/finance/goals";
import { Button } from "./ui/button";
import { ButtonLink } from "./ui/button-link";

const field = "block w-full min-w-0 min-h-[44px] rounded-md border border-muted bg-canvas px-1";
const labels = {
  buy: "Purchase",
  sell: "Sale",
  sip: "SIP instalment",
  dividend: "Dividend",
  fee: "Fee",
  price: "Price or correction",
  split: "Share split",
  bonus: "Bonus issue",
};
type Run = (body: { op: string; [key: string]: unknown }) => Promise<unknown>;
type Save = (change: object) => void;

// Only counts interpolate. Prices and balances always display their recorded value.
function HoldingCount({ count }: { count: number }) {
  const output = useRef<HTMLSpanElement>(null);
  const current = useRef(0);
  useLayoutEffect(() => {
    const node = output.current;
    if (!node) return;
    const start = performance.now(),
      initial = current.current;
    const motion = matchMedia("(prefers-reduced-motion: no-preference)");
    let frame = 0;
    function draw(now: number) {
      const progress = motion.matches ? Math.min(1, Math.max(0, (now - start) / 320)) : 1;
      current.current = Math.round(count + (initial - count) * (1 - progress) ** 3);
      node!.textContent = String(current.current);
      if (progress < 1) frame = requestAnimationFrame(draw);
    }
    draw(start);
    return () => cancelAnimationFrame(frame);
  }, [count]);
  return (
    <span className="self-end py-1 text-caption tabular-nums text-muted">
      <span aria-hidden="true" ref={output}>
        {count}
      </span>
      <span className="sr-only">{count}</span> {count === 1 ? "holding" : "holdings"}
    </span>
  );
}

function RecordEntry({ save, busy }: { save: Save; busy: boolean }) {
  const [symbol, setSymbol] = useState<SymbolId>("INEQ");
  const [kind, setKind] = useState<Entry["kind"]>("buy");
  const trade = kind === "buy" || kind === "sell" || kind === "sip";
  const action = kind === "split" || kind === "bonus";
  const foreign = kind === "price" && symbol === "a_staff_shares";
  return (
    <details className="border-t border-line pt-2">
      <summary className="cursor-pointer font-semibold text-primary">
        Record a synthetic investment or price
      </summary>
      <p className="my-1 text-caption text-muted">
        Record completed activity only. All cash flows use an external synthetic account. Never
        enter a transaction already included in another account. Price entries replace earlier
        quotes for the same day. STAFF_SHARES requires a same-day USD rate.
      </p>
      <form
        className="grid gap-2 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          const data = Object.fromEntries(new FormData(e.currentTarget));
          save({
            type: "record",
            event: {
              symbol,
              kind,
              ...data,
              ...(action ? { multiple: Number(data.multiple) } : {}),
            },
          });
        }}
      >
        <label className="min-w-0">
          Instrument
          <select
            className={field}
            value={symbol}
            onChange={(e) => {
              setSymbol(e.target.value as SymbolId);
              setKind("buy");
            }}
          >
            {symbols.map((s) => (
              <option value={s} key={s}>
                {instruments[s][0]}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0">
          Record type
          <select
            className={field}
            value={kind}
            onChange={(e) => setKind(e.target.value as Entry["kind"])}
          >
            {Object.entries(labels)
              .filter(([id]) => supported(symbol, id))
              .map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
          </select>
        </label>
        <label className="min-w-0">
          Record date
          <input
            className={field}
            type="date"
            name="date"
            min="2000-01-01"
            max={today}
            required
            defaultValue={today}
          />
        </label>
        {trade && (
          <label>
            Units
            <input className={field} name="units" inputMode="decimal" required maxLength={13} />
          </label>
        )}
        {action ? (
          <label>
            New units per old unit
            <input className={field} type="number" name="multiple" min={2} max={10} required />
          </label>
        ) : (
          <label>
            {kind === "price"
              ? foreign
                ? "USD per share"
                : "INR per unit"
              : trade
                ? "Gross total (INR)"
                : "Amount (INR)"}
            <input
              key={kind}
              className={field}
              inputMode="decimal"
              name="amount"
              maxLength={kind === "price" ? 15 : 11}
              required
            />
          </label>
        )}
        {trade && (
          <label>
            Trade fee (INR)
            <input
              className={field}
              name="fee"
              inputMode="decimal"
              defaultValue="0"
              maxLength={11}
              required
            />
          </label>
        )}
        {foreign && (
          <label>
            INR per USD
            <input className={field} name="fx" inputMode="decimal" maxLength={15} required />
          </label>
        )}
        <Button type="submit" disabled={busy}>
          Save record
        </Button>
      </form>
    </details>
  );
}

function History({ holding: h }: { holding: Portfolio["holdings"][number] }) {
  const [chosen, choose] = useState(h.history.length - 1);
  const point = h.history[chosen];
  const max = h.history.reduce((n, p) => (BigInt(p.minor) > n ? BigInt(p.minor) : n), 1n);
  return (
    <div className="rounded-lg bg-sunken p-2 space-y-1">
      <h3 className="font-semibold">
        {h.name} · {h.units} units
      </h3>
      <p className="text-caption text-muted">
        {h.category} · {h.source} ·{" "}
        {h.observedAt
          ? formatDate(istDate(h.observedAt))
          : h.status === "closed"
            ? "Closed"
            : "Missing valuation"}
      </p>
      <p>
        Open cost {h.cost} · Realised {h.realised} · Unrealised {h.unrealised ?? "Unknown"} · XIRR{" "}
        {h.annual ?? "Unavailable"}
      </p>
      {point ? (
        <>
          <p className="text-caption">Value at each quote · select a bar for details</p>
          <div className="flex items-end gap-1 overflow-x-auto">
            {h.history.map((v, i) => (
              <button
                key={i}
                type="button"
                className="flex h-12 min-w-[44px] flex-1 items-end rounded-md border border-line p-0.5"
                aria-pressed={chosen === i}
                aria-label={formatDate(v.date) + " · " + v.value + " at " + v.price}
                onClick={() => choose(i)}
                onFocus={() => choose(i)}
              >
                <span
                  className={
                    "block w-full rounded-sm motion-safe:transition-all " +
                    (chosen === i ? "bg-primary" : "bg-muted")
                  }
                  style={{ height: String((BigInt(v.minor) * 100n) / max) + "%" }}
                />
              </button>
            ))}
          </div>
          <p aria-live="polite" className="tabular-nums">
            {formatDate(point.date)} · {point.price} per unit · {point.value}
          </p>
        </>
      ) : (
        <p className="text-caption">Add a dated quote to see valuation history.</p>
      )}
    </div>
  );
}

export function PortfolioPanel({
  report: r,
  personal = false,
  run,
  busy = false,
}: {
  report: Portfolio;
  personal?: boolean;
  run?: Run;
  busy?: boolean;
}) {
  const [filter, setFilter] = useState("All");
  const [focus, setFocus] = useState("");
  const [saved, setSaved] = useState<number | null>(null);
  const [order, setOrder] = useState("register");
  const [direction, setDirection] = useState(1);
  const [undoRevision, setUndoRevision] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const from = useRef(new Map<Element, number>());
  useLayoutEffect(() => {
    const positions = from.current;
    const moves: Animation[] = [];
    for (const [element, top] of positions) {
      const dy = top - element.getBoundingClientRect().top;
      if (dy && matchMedia("(prefers-reduced-motion: no-preference)").matches)
        moves.push(
          element.animate([{ translate: "0 " + dy + "px" }, { translate: "0 0" }], {
            duration: 300,
            easing: "cubic-bezier(.2,.8,.2,1)",
          }),
        );
    }
    positions.clear();
    return () => moves.forEach((move) => move.cancel());
  }, [order, filter]);
  const shown = r.holdings.filter((h) => filter === "All" || h.category === filter);
  if (order === "name") shown.sort((a, b) => a.name.localeCompare(b.name, "en"));
  if (order === "share") shown.sort((a, b) => (b.share ?? -1) - (a.share ?? -1));
  const active = shown.find((h) => h.symbol === focus) ?? shown[0];
  const save: Save = (change) => {
    setSaved(r.revision + 1);
    void run?.({ op: "portfolio", revision: r.revision, change });
  };
  return (
    <section id="investments" className="glass-panel wide min-w-0 space-y-2 rounded-lg p-2 sm:p-3">
      <h2 className="flex items-center gap-1 text-title">
        <ChartNoAxesCombined aria-hidden /> Investment portfolio
      </h2>
      {personal && !r.holdings.length && !r.events.length ? (
        <p className="empty-message">
          No holdings recorded. Only verified positions count toward net worth.
        </p>
      ) : (
        <>
          <p className="text-caption text-muted">
            Synthetic register · {today} ·{" "}
            {r.current ? "Current" : r.complete ? "Stale quotes" : "Partial coverage"} · INR
          </p>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 xl:grid-cols-3">
            {[
              ["Priced value", r.value],
              ["Open cost", r.cost],
              ["Total gain", r.gain],
              ["Realised gain", r.realised],
              ["Unrealised gain", r.unrealised],
              ["XIRR · annualised", r.annual],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0 rounded-md border border-line bg-sunken p-2">
                <p className="text-caption text-muted">{label}</p>
                <strong className="text-lead tabular-nums [overflow-wrap:anywhere]">
                  {value ?? "Unavailable"}
                </strong>
              </div>
            ))}
          </div>
          <p>
            Gross invested {r.invested} · Dividends {r.dividends} · Fees {r.fees} · Gain on gross
            contributions {r.absolute ?? "Unavailable"}
          </p>
          {r.planned.map((p) => (
            <p key={p.name + p.date} className="text-caption text-muted">
              {p.name} · {p.amount} planned for {formatDate(p.date)} · excluded until invested
            </p>
          ))}
          {!r.current && (
            <p className="rounded-md border border-line p-1 text-caption">
              Review missing or stale prices. Allocation covers priced positions only. XIRR requires
              fresh values and conventional cash flows.{" "}
              {r.omitted.map((n) => n + " needs opening positions and prices. ")}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <label className="block max-w-xs">
              Filter holdings
              <select
                className={field}
                value={filter}
                onChange={(e) => {
                  setUndoRevision(null);
                  setFilter(e.target.value);
                }}
              >
                <option>All</option>
                {[...new Set(r.holdings.map((h) => h.category))].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Sort holdings
              <select
                className={field}
                value={order}
                onChange={(e) => {
                  for (const child of list.current?.children ?? [])
                    from.current.set(child, child.getBoundingClientRect().top);
                  if (active) setFocus(active.symbol);
                  setOrder(e.target.value);
                }}
              >
                <option value="register">Register order</option>
                <option value="share">Largest allocation</option>
                <option value="name">Name A–Z</option>
              </select>
            </label>
            <HoldingCount count={shown.length} />
          </div>
          <div className="grid min-w-0 gap-2 lg:grid-cols-2">
            <div ref={list} className="holding-list min-w-0 space-y-1">
              {shown.map((h, index) => (
                <button
                  className="block w-full rounded-md border border-line p-1 text-left hover:bg-sunken aria-pressed:bg-sunken"
                  key={h.symbol}
                  aria-pressed={active === h}
                  onClick={() => {
                    setUndoRevision(null);
                    setDirection(active && index < shown.indexOf(active) ? -1 : 1);
                    setFocus(h.symbol);
                  }}
                >
                  <span className="flex flex-wrap justify-between gap-1">
                    <strong>{h.name}</strong>
                    <span className="tabular-nums">{h.value ?? "Unpriced"}</span>
                  </span>
                  <span className="text-caption text-muted">
                    {h.share === null ? "Excluded" : formatBasisPoints(h.share)} · {h.status}
                  </span>
                  <span className="block h-1 rounded-full bg-canvas">
                    <span
                      className="block h-full rounded-full bg-primary motion-safe:transition-all"
                      style={{ width: (h.share ?? 0) / 100 + "%" }}
                    />
                  </span>
                </button>
              ))}
            </div>
            <div className="min-w-0">
              {active ? (
                <div
                  key={active.symbol + r.revision}
                  className={
                    undoRevision === r.revision
                      ? "undo-reveal"
                      : direction === 1
                        ? "enter-next"
                        : "enter-previous"
                  }
                >
                  <History holding={active} />
                </div>
              ) : (
                <p className="empty-message">No positions for this filter.</p>
              )}
            </div>
          </div>
          <details>
            <summary className="cursor-pointer font-semibold">
              Performance method and scenarios
            </summary>
            <p className="mt-1">
              A uniform 10% decline gives {r.downside}. A 10% rise gives {r.upside}. Both apply only
              to priced holdings. These are sensitivity tests, not forecasts.
            </p>
            <p className="text-caption text-muted">
              FIFO matches oldest units first. Total gain combines realised and unrealised gains
              plus dividends less standalone fees. Trade fees are already included. XIRR uses dated
              net cash flows and terminal value on an actual/365 basis. Taxes excluded. Freshness
              uses the demo clock.
            </p>
          </details>
        </>
      )}
      <details>
        <summary className="cursor-pointer font-semibold">
          Activity and quotes · {r.events.length}
        </summary>
        {[...r.events].reverse().map((e, i) => (
          <p key={i} className="border-b border-line py-1 text-caption">
            {formatDate(e.date)} · {instruments[e.symbol][0]} · {labels[e.kind]} ·{" "}
            {"multiple" in e
              ? e.multiple + " for 1"
              : ("units" in e ? e.units + " units · fee ₹" + e.fee + " · " : "") +
                (e.kind === "price" && e.fx ? "$" + e.amount + " × ₹" + e.fx : "₹" + e.amount)}{" "}
            ·{" "}
            {i < r.custom
              ? "Manual"
              : r.mappings.amfi && i === r.custom
                ? "AMFI · 990001"
                : "Fixture"}
          </p>
        ))}
        {run && r.custom > 0 && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              if (window.confirm("Remove the most recent manual entry and recalculate?")) {
                setUndoRevision(r.revision + 1);
                save({ type: "undo" });
              }
            }}
          >
            <Undo2 aria-hidden size={16} />
            Undo last entry
          </Button>
        )}
      </details>
      {personal ? null : run ? (
        <RecordEntry save={save} busy={busy} />
      ) : (
        <ButtonLink href="/workspace">Open private investment register</ButtonLink>
      )}

      {saved === r.revision && <p role="status">Portfolio updated · revision {r.revision}</p>}
    </section>
  );
}
