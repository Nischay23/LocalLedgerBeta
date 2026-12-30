"use client";
import { useState } from "react";
import { formatBasisPoints } from "@/modules/finance/goals";
import { allocateLargestRemainder, formatMoney, Money, type MoneyJSON } from "@/lib/money";

type Asset = { name: string; value: MoneyJSON; freshness: string };
const colors = ["var(--jv-primary)", "var(--mint)", "var(--sky)", "var(--jv-warning-fg)"];
export function Allocation({ assets }: { assets: Asset[] }) {
  const [active, setActive] = useState(0);
  const selected = assets[active];
  if (!selected) return <p className="empty-message">No positive balances to compare.</p>;
  const parts = allocateLargestRemainder(
    10000n,
    assets.map((a) => BigInt(a.value.amount_minor)),
  ).map(Number);
  return (
    <section className="glass-panel wide rounded-lg p-3">
      <h2 className="text-title">Asset allocation</h2>
      <p className="text-caption text-muted">
        Share of positive, valued assets including cash and deposits. Debt and unpriced holdings are
        excluded.
      </p>
      <div className="allocation">
        <div className="donut">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            {parts.map((p, i) => (
              <circle
                key={assets[i]!.name}
                cx="60"
                cy="60"
                r="48"
                fill="none"
                stroke={colors[i % colors.length]}
                pathLength="10000"
                strokeDasharray={p + " " + (10000 - p)}
                strokeDashoffset={-parts.slice(0, i).reduce((a, b) => a + b, 0)}
                strokeWidth={active === i ? 17 : 12}
                opacity={active === i ? 1 : 0.58}
              />
            ))}
          </svg>
          <div aria-live="polite">
            <strong>{formatBasisPoints(parts[active]!)}</strong>
            <span>{selected.name}</span>
          </div>
        </div>
        <div className="asset-list">
          {assets.map((a, i) => (
            <button
              type="button"
              key={a.name}
              onFocus={() => setActive(i)}
              onClick={() => setActive(i)}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") setActive(i);
              }}
              aria-pressed={i === active}
            >
              <span style={{ background: colors[i % colors.length] }} />
              <span>
                {a.name}
                <small>
                  {formatBasisPoints(parts[i]!)} · {a.freshness}
                </small>
              </span>
              <strong>{formatMoney(Money.fromJSON(a.value))}</strong>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
