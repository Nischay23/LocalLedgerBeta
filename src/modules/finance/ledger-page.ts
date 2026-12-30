import { Money, type MoneyJSON } from "@/lib/money";

export type LedgerRow = {
  id: string;
  day: string;
  account: string;
  description: string;
  category: string | null;
  kind: string;
  amount: MoneyJSON;
  excluded: boolean;
};
export type LedgerIndex = Pick<LedgerRow, "id" | "day" | "amount">;
export type LedgerFilters = {
  from?: string | undefined;
  to?: string | undefined;
  category?: string | undefined;
};

export function monthlyTotals(rows: LedgerRow[]) {
  const buckets = new Map<string, { income: Money; spending: Money }>();
  for (const row of rows) {
    if (row.excluded || row.kind === "transfer" || row.kind === "card_payment") continue;
    const month = row.day.slice(0, 7);
    const totals = buckets.get(month) ?? { income: Money.zero(), spending: Money.zero() };
    const amount = Money.fromJSON(row.amount);
    if (row.kind === "income") totals.income = totals.income.add(amount);
    else if (row.kind === "expense" || row.kind === "refund")
      totals.spending = totals.spending.subtract(amount);
    buckets.set(month, totals);
  }
  return Array.from(buckets, ([month, { income, spending }]) => ({
    month,
    income: income.toJSON(),
    spending: spending.toJSON(),
    net: income.subtract(spending).toJSON(),
  })).sort((a, b) => b.month.localeCompare(a.month));
}
export function pageRows(
  all: LedgerRow[],
  query: string,
  kind: string,
  offset: number,
  limit: number,
  filters: LedgerFilters = {},
) {
  const term = query.trim().toLowerCase();
  const filtered = all.filter(
    (r) =>
      (!kind || r.kind === kind) &&
      (!filters.from || r.day >= filters.from) &&
      (!filters.to || r.day <= filters.to) &&
      (!filters.category || r.category === filters.category) &&
      (!term ||
        [r.day, r.kind, r.kind.replaceAll("_", " "), r.category ?? "", r.description, r.account]
          .join(" ")
          .toLowerCase()
          .includes(term)),
  );
  return {
    months: monthlyTotals(filtered),
    rows: filtered.slice(offset, offset + limit),
    count: filtered.length,
    net: Money.sum(
      filtered.filter((r) => !r.excluded).map((r) => Money.fromJSON(r.amount)),
    ).toJSON(),
  };
}
export type LedgerPage = ReturnType<typeof pageRows>;
