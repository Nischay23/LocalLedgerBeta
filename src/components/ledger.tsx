"use client";
import { ArrowUpRight, ArrowDownLeft, ArrowLeftRight, SearchX } from "lucide-react";
import { useState } from "react";
import { useSearchTerm } from "./use-search";
import { formatDate, formatInstantIST, monthLabel, monthOf } from "@/lib/dates";
import { getDemoDataset, demoContext } from "@/lib/demo";
import { formatMoney } from "@/lib/money";
import { dataQuality } from "@/modules/finance/data-quality";
import { ledger } from "@/modules/finance/ledger";
import { TRANSACTION_KINDS } from "@/modules/finance/schema";
import { Button } from "./ui/button";

const empty = { month: "", account: "", kind: "", query: "" };
const field =
  "block mt-0.5 min-h-[44px] w-full rounded-md bg-canvas border border-muted px-1 text-body text-fg";

export function Ledger() {
  const [dataset] = useState(() => getDemoDataset());
  const [filters, set] = useState(empty);
  const query = useSearchTerm(filters.query);
  const { rows, income, expenses, counted, duplicates } = ledger(dataset, { ...filters, query });
  const { sources } = dataQuality({ ...demoContext, dataset });
  const months = Array.from(new Set(dataset.transactions.map((t) => monthOf(t.postedDate))))
    .sort()
    .reverse();
  return (
    <section className="ledger space-y-2" aria-label="Ledger">
      <div className="rounded-lg border border-line bg-surface p-2">
        <div className="grid gap-1 text-caption text-muted sm:grid-cols-2 xl:grid-cols-4">
          <label>
            Search transactions
            <input
              type="search"
              value={filters.query}
              className={field}
              onChange={(e) => set({ ...filters, query: e.target.value })}
              placeholder="Merchant or category"
            />
          </label>
          <label>
            Month
            <select
              value={filters.month}
              className={field}
              onChange={(e) => set({ ...filters, month: e.target.value })}
            >
              <option value="">All months</option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Account
            <select
              value={filters.account}
              className={field}
              onChange={(e) => set({ ...filters, account: e.target.value })}
            >
              <option value="">All accounts</option>
              {dataset.accounts
                .filter((a) => dataset.transactions.some((t) => t.accountId === a.id))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Type
            <select
              value={filters.kind}
              className={field}
              onChange={(e) => set({ ...filters, kind: e.target.value })}
            >
              <option value="">All types</option>
              {TRANSACTION_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k.replace("_", " ")}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-1 flex items-center justify-between gap-1 text-caption">
          <p role="status">
            {rows.length} matching · {counted} counted
          </p>
          <Button variant="ghost" onClick={() => set(empty)}>
            Clear filters
          </Button>
        </div>
        <dl className="my-1 grid gap-1 sm:grid-cols-2">
          {(
            [
              ["Income", income],
              ["Expenses after refunds", expenses],
            ] as const
          ).map(([name, amount]) => (
            <div key={name} className="rounded-md bg-sunken p-2">
              <dt className="text-caption text-muted">{name}</dt>
              <dd className="text-title font-semibold tabular-nums">{formatMoney(amount)}</dd>
            </div>
          ))}
        </dl>
        <p className="text-caption text-muted">
          Filtered totals exclude transfers, card payments and pending entries. Open a row for its
          source and last sync.
        </p>
        {duplicates.length > 0 && (
          <p className="mt-1 rounded-sm bg-warning-bg p-1 text-warning-fg">
            Unresolved duplicates in these months remain counted until review.
          </p>
        )}
      </div>
      {!rows.length && (
        <p className="empty-message">
          <SearchX aria-hidden />
          No matching transactions. Try clearing a filter.
        </p>
      )}
      <ul className="divide-y divide-line rounded-lg bg-surface">
        {rows.map((t) => {
          const Icon =
            t.kind === "transfer" || t.kind === "card_payment"
              ? ArrowLeftRight
              : t.amount.isNegative()
                ? ArrowUpRight
                : ArrowDownLeft;
          const source = sources.find((s) => s.id === t.account.sourceId);
          return (
            <li key={t.id} className="p-2">
              <details>
                <summary className="transaction">
                  <span data-income={!t.amount.isNegative()}>
                    <Icon aria-hidden size={19} />
                  </span>
                  <span className="font-medium">{t.description}</span>{" "}
                  <span className="transaction-value font-semibold tabular-nums">
                    {formatMoney(t.amount, { sign: "always" })}
                  </span>
                  <span className="mt-0.5 block text-caption text-muted">
                    {formatDate(t.postedDate)} · {t.account.name} · {t.kind.replace("_", " ")}
                    {t.category && " · " + t.category} ·{" "}
                    {t.supersededBy ? "replaced pending entry" : t.status}
                  </span>
                </summary>
                <p className="mt-1 rounded-md bg-sunken p-1 text-caption">
                  {source?.name} · {source?.state} ·{" "}
                  {source?.lastSyncedAt
                    ? "Last sync " + formatInstantIST(source.lastSyncedAt)
                    : "No sync date"}
                  {t.linkId && " · Linked settlement " + t.linkId}
                  {t.supersededBy && " · Replaced by " + t.supersededBy}
                </p>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
