import { monthOf } from "@/lib/dates";
import { Money } from "@/lib/money";
import { summariseMonth } from "./cash-flow";
import type { Dataset } from "./schema";

export function ledgerRows(
  dataset: Dataset,
  filters: { month?: string; account?: string; kind?: string; query?: string } = {},
) {
  const accounts = new Map(dataset.accounts.map((a) => [a.id, a]));
  const categories = new Map(dataset.categories.map((c) => [c.id, c.name]));
  const term = filters.query?.trim().toLowerCase();
  const rows = dataset.transactions
    .filter(
      (t) =>
        (!filters.month || monthOf(t.postedDate) === filters.month) &&
        (!filters.account || t.accountId === filters.account) &&
        (!filters.kind || t.kind === filters.kind),
    )
    .map((t) => {
      const account = accounts.get(t.accountId)!;
      const category = t.categoryId ? categories.get(t.categoryId) : undefined;
      return { ...t, account, category };
    })
    .filter(
      (t) =>
        !term ||
        [t.description, t.category, t.account.name, t.postedDate].some((v) =>
          v?.toLowerCase().includes(term),
        ),
    )
    .sort((a, b) => b.postedDate.localeCompare(a.postedDate) || a.id.localeCompare(b.id));
  return rows;
}

export function ledger(dataset: Dataset, filters: Parameters<typeof ledgerRows>[1] = {}) {
  const rows = ledgerRows(dataset, filters);
  const months = new Set(rows.map((t) => monthOf(t.postedDate)));
  const summaries = Array.from(months, (m) =>
    summariseMonth({ ...dataset, transactions: rows }, m),
  );
  return {
    rows,
    income: Money.sum(summaries.map((m) => m.income)),
    expenses: Money.sum(summaries.map((m) => m.netExpenses)),
    counted: summaries.reduce((n, m) => n + m.counted, 0),
    duplicates: dataset.unresolvedDuplicates.filter(
      (d) => months.has(d.month) && (!filters.account || filters.account === d.accountId),
    ),
  };
}
