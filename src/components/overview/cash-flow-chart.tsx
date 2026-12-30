"use client";
import { useState } from "react";
import { formatMoney, Money, type MoneyJSON } from "@/lib/money";
import { barLength, chartScale } from "./chart-scale";
import { monthLabel } from "@/lib/dates";
type Row = { month: string; income: MoneyJSON; expenses: MoneyJSON; net: MoneyJSON };
export function CashFlowChart({
  rows,
  initialMonth,
}: {
  rows: Row[];
  initialMonth?: string | undefined;
}) {
  const [selected, setSelected] = useState<string | undefined>(initialMonth);
  const row = rows.find((m) => m.month === selected) ?? rows.at(-2) ?? rows.at(-1);
  if (!row) return <p>No monthly activity recorded.</p>;
  const amounts = rows.flatMap((m) => [
    BigInt(m.income.amount_minor),
    BigInt(m.expenses.amount_minor),
  ]);
  const high = amounts.reduce((a, b) => (a > b ? a : b), 0n);
  const low = amounts.reduce((a, b) => (a < b ? a : b), 0n);
  const { ticks, top } = chartScale(high - low);
  const percent = (n: bigint) => barLength(n, top, 10000) / 100 + "%";
  const amount = (v: MoneyJSON) => formatMoney(Money.fromJSON(v));
  const bar = (v: MoneyJSON, type: string) => {
    const n = BigInt(v.amount_minor);
    return (
      <span
        className={"bar " + type}
        style={{ height: percent(n < 0n ? -n : n), bottom: percent((n < 0n ? n : 0n) - low) }}
      />
    );
  };
  return (
    <div className="flow">
      <div className="chart-key">
        <span>Income</span>
        <span>Expenses</span>
      </div>
      <div className="plot">
        <div
          role="img"
          aria-label="Income and expenses by month in rupees. Choose a month for exact values."
        >
          {ticks.map((t) => (
            <span className="tick" key={String(t)} style={{ bottom: percent(t) }}>
              {formatMoney(Money.fromMinor(t + low), { minorUnits: "whenNonZero" })}
            </span>
          ))}
        </div>
        <div className="series">
          {rows.map((m) => (
            <button
              type="button"
              key={m.month}
              onClick={() => setSelected(m.month)}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") setSelected(m.month);
              }}
              onFocus={() => setSelected(m.month)}
              onKeyDown={(e) => {
                if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                e.preventDefault();
                const sibling =
                  e.key === "ArrowRight"
                    ? e.currentTarget.nextElementSibling
                    : e.currentTarget.previousElementSibling;
                if (sibling instanceof HTMLButtonElement) sibling.focus();
              }}
              aria-pressed={row === m}
              aria-label={
                monthLabel(m.month) +
                " · Income " +
                amount(m.income) +
                " · Expenses " +
                amount(m.expenses)
              }
            >
              {bar(m.income, "in")}
              {bar(m.expenses, "out")}
              <span className="axis-label">{monthLabel(m.month).slice(0, 3)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="chart-readout" aria-live="polite">
        <div>
          <small>{monthLabel(row.month)} · Net</small>
          <strong data-negative={BigInt(row.net.amount_minor) < 0n}>
            <span className="amount-roll" key={row.net.amount_minor}>
              {amount(row.net)}
            </span>
          </strong>
        </div>
        <div>
          <small>Income</small>
          {amount(row.income)}
        </div>
        <div>
          <small>Expenses</small>
          {amount(row.expenses)}
        </div>
      </div>
    </div>
  );
}
