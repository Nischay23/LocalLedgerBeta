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
  const [chart, setChart] = useState<"Trend" | "Bars" | "Split">(initialMonth ? "Trend" : "Bars");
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
  const trend = chart === "Trend" && rows.length > 1;
  const point = (v: MoneyJSON) => barLength(BigInt(v.amount_minor) - low, top, 10000) / 100;
  const track = (key: "income" | "expenses") =>
    rows
      .map((item, index) => ((index + 0.5) * 100) / rows.length + "," + (100 - point(item[key])))
      .join(" ");
  return (
    <div className="flow" data-chart={trend ? "Trend" : chart === "Split" ? "Split" : "Bars"}>
      <div className="chart-controls" role="group" aria-label="Cash flow view">
        {(["Trend", "Bars", "Split"] as const).map((mode) => (
          <button
            key={mode}
            aria-pressed={chart === mode}
            type="button"
            onClick={() => setChart(mode)}
          >
            {mode}
          </button>
        ))}
      </div>
      <div className="chart-key">
        <span>Income</span>
        <span>Expenses</span>
      </div>
      <div className="plot">
        {chart === "Split" ? (
          <AllocationFlow row={row} />
        ) : (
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
        )}
        {trend && (
          <svg
            aria-hidden="true"
            className="trend-lines"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
          >
            {(["income", "expenses"] as const).map((key) => (
              <polyline
                key={key}
                stroke={key === "income" ? "var(--bar-a)" : "var(--bar-b)"}
                strokeDasharray={key === "income" ? undefined : "6 4"}
                fill="none"
                strokeWidth="2.4"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                points={track(key)}
              />
            ))}
          </svg>
        )}
        <div className="series">
          {rows.map((m) => (
            <button
              type="button"
              key={m.month}
              onClick={() => setSelected(m.month)}
              onPointerEnter={(e) => {
                if (chart !== "Split" && e.pointerType === "mouse") setSelected(m.month);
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
              {trend ? (
                <>
                  <i aria-hidden className="dot in" style={{ bottom: point(m.income) + "%" }} />
                  <i aria-hidden className="dot out" style={{ bottom: point(m.expenses) + "%" }} />
                </>
              ) : (
                chart !== "Split" && (
                  <>
                    {bar(m.income, "in")}
                    {bar(m.expenses, "out")}
                  </>
                )
              )}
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
// Only draw proportional ribbons when the recorded flows form a real partition.
// Negative spending, a deficit or no income stays in the exact signed chart.
function AllocationFlow({ row }: { row: Row }) {
  const income = BigInt(row.income.amount_minor);
  const expenses = BigInt(row.expenses.amount_minor);
  const net = BigInt(row.net.amount_minor);
  if (income <= 0n || net < 0n || expenses < 0n || net + expenses !== income)
    return (
      <p className="split-note">
        {income <= 0n
          ? "No positive income recorded."
          : expenses < 0n
            ? "Net refunds exceed expenses."
            : net < 0n
              ? "Expenses exceed recorded income."
              : "Incomplete cash flow."}{" "}
        Use Bars for signed amounts.
      </p>
    );
  const boundary = barLength(expenses, income, 1000) / 10;
  return (
    <div
      className="income-stream"
      role="img"
      aria-label={
        monthLabel(row.month) +
        " · Income " +
        formatMoney(Money.fromJSON(row.income)) +
        ", expenses " +
        formatMoney(Money.fromJSON(row.expenses)) +
        ", net " +
        formatMoney(Money.fromJSON(row.net))
      }
    >
      <span>Income</span>
      <svg aria-hidden="true" viewBox="0 0 300 124" preserveAspectRatio="none">
        {expenses > 0n && (
          <path
            d={
              "M0 12C130 12 170 0 300 0v" +
              boundary +
              "C170 " +
              boundary +
              " 130 " +
              (12 + boundary) +
              " 0 " +
              (12 + boundary) +
              "Z"
            }
            fill="var(--jv-primary)"
          />
        )}
        {net > 0n && (
          <path
            d={
              "M0 " +
              (12 + boundary) +
              "C130 " +
              (12 + boundary) +
              " 170 " +
              (24 + boundary) +
              " 300 " +
              (24 + boundary) +
              "V124C170 124 130 112 0 112Z"
            }
            fill="var(--gain)"
          />
        )}
      </svg>
      <div>
        <span>Expenses</span>
        <span>Net</span>
      </div>
    </div>
  );
}
