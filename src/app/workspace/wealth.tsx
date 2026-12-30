import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { formatDate, istDate } from "@/lib/dates";
import { Money, formatMoney, divRound } from "@/lib/money";
import type { FinanceView } from "./finance-panel";

type Source = FinanceView["positions"][number];
const types: Record<string, string> = {
  bank: "Bank balances",
  broker_cash: "Broker cash",
  broker_holdings: "Securities & other holdings",
  mutual_fund: "Funds",
  staff_equity: "Employee equity",
  deposit: "Deposits",
  loan: "Loans",
  credit_card: "Cards",
};
const isPortfolio = (s: Source) =>
  ["broker_holdings", "mutual_fund", "staff_equity", "deposit"].includes(s.kind);
function tenths(value: bigint, total: bigint) {
  const n = total > 0n ? Number(divRound(value * 1000n, total)) : 0;
  return Math.min(1000, Math.max(0, n));
}
function share(value: bigint, total: bigint) {
  return tenths(value, total) / 10;
}
export function Wealth({
  positions,
  portfolio = false,
  assets,
  liabilities,
}: {
  positions: Source[];
  portfolio?: boolean;
  assets?: string;
  liabilities?: string;
}) {
  const [filter, setActive] = useState("");
  const investments = positions.filter(isPortfolio);
  const selected = portfolio ? investments : positions;
  const amount = (s: Source) => (s.amount ? Money.fromJSON(s.amount).amountMinor : 0n);
  const sum = (list: Source[]) => list.reduce((a, s) => a + amount(s), 0n);
  const total = sum(investments);
  const counted = investments.filter((s) => s.amount !== null);
  const display = counted.length ? formatMoney(Money.fromMinor(total)) : "Unpriced";
  const grouped = Array.from(new Set(investments.map((s) => s.kind)), (kind) => {
    const rows = investments.filter((s) => s.kind === kind);
    return { kind, rows, value: sum(rows) };
  }).sort((a, b) => Number(b.value - a.value));
  const focused = portfolio && total > 0n ? grouped.find((g) => g.kind === filter) : undefined;
  const active = focused?.kind;
  const visible = focused?.rows ?? selected;
  const freshness = visible.filter((s) => !s.amount || s.freshness !== "fresh").length;
  // Use cumulative endpoints so rounded segments meet at exactly one full turn.
  const arcs = grouped.map(({ kind, value }, index) => {
    const before = grouped.slice(0, index).reduce((n, group) => n + group.value, 0n);
    const start = tenths(before, total);
    return { kind, start: start / 10, length: (tenths(before + value, total) - start) / 10 };
  });
  if (!selected.length)
    return portfolio ? (
      <section className="wealth">
        <div className="wealth-heading">
          <h2>Portfolio value</h2>
          <strong>Unpriced</strong>
          <small>
            Import a holdings CSV or enter a dated valuation to see allocation. Gains need a
            verified cost history.
          </small>
        </div>
      </section>
    ) : null;
  return (
    <section
      className="wealth"
      aria-label={portfolio ? "Portfolio allocation" : "Net worth breakdown"}
    >
      {portfolio ? (
        <>
          <div className="allocation-overview">
            <div className="wealth-heading">
              <h2>Portfolio value</h2>
              <strong>{display}</strong>
              <small>
                {counted.length} of {selected.length} valuations included
              </small>
            </div>
            {total > 0n && (
              <div className="allocation-ring" aria-hidden>
                <svg viewBox="0 0 112 112" fill="none">
                  {arcs.map(
                    ({ kind, start, length }) =>
                      length > 0 && (
                        <circle
                          key={kind}
                          data-kind={kind}
                          data-muted={!!active && active !== kind}
                          cx="56"
                          cy="56"
                          r="48"
                          transform="rotate(-90 56 56)"
                          pathLength="100"
                          strokeDasharray={length + " " + (100 - length)}
                          strokeDashoffset={-start}
                        />
                      ),
                  )}
                </svg>
                <div>
                  {focused
                    ? focused.rows.some((s) => s.amount)
                      ? share(focused.value, total) + "%"
                      : "—"
                    : counted.length}
                  <small>{focused ? "Selected" : "Valued"}</small>
                </div>
              </div>
            )}
          </div>
          {total > 0n && (
            <div
              className="wealth-allocation"
              role="group"
              aria-label="Filter investments by asset class"
            >
              {grouped.map(({ kind, rows, value }) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={active === kind}
                  onClick={() => setActive(active === kind ? "" : kind)}
                >
                  <span>
                    <i data-kind={kind} />
                    {types[kind]}
                  </span>
                  <span>{rows.some((s) => s.amount) ? share(value, total) + "%" : "—"}</span>
                  <b>
                    {rows.some((s) => s.amount) ? formatMoney(Money.fromMinor(value)) : "Unpriced"}
                  </b>
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="worth-parts">
          <div>
            Assets<b>{selected.some((s) => s.amount && s.side === "asset") ? assets : "Unknown"}</b>
          </div>
          <div>
            Liabilities
            <b>
              {selected.some((s) => s.amount && s.side === "liability") ? liabilities : "Unknown"}
            </b>
          </div>
          <Link href="/portfolio">
            Investments <ArrowUpRight size={16} aria-hidden />
            <b>{counted.length ? display : "Add holdings"}</b>
          </Link>
        </div>
      )}
      <details key={active ?? "all"} open={!!active}>
        <summary>
          <ChevronRight size={16} aria-hidden />
          {active ? types[active] : "Balance sources"}
          <small>{freshness ? freshness + " to review" : "All dated"}</small>
        </summary>
        <ul tabIndex={0} aria-label="Balance details">
          {visible.map((s) => (
            <li key={s.id}>
              <div>
                {s.name}
                <small>
                  {types[s.kind]} · {s.observedAt ? formatDate(istDate(s.observedAt)) : "No date"} ·{" "}
                  {s.freshness}
                </small>
                <small>{s.source}</small>
              </div>
              <b>
                {s.side === "liability" && s.amount ? "− " : ""}
                {s.value}
              </b>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
