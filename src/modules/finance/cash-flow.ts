import { istDate, lastMonths, monthLabel, monthOf } from "@/lib/dates";
import { Money } from "@/lib/money";
import type { FinanceContext } from "./context";
import type { Category, Dataset } from "./schema";

export interface CategoryTotal {
  categoryId: string;
  name: string;
  group: Category["group"];
  /** Net of refunds. */
  amount: Money;
}

export interface MonthSummary {
  month: string;
  label: string;
  /** The month containing "now": figures are to date, not final. */
  isPartial: boolean;
  income: Money;
  grossExpenses: Money;
  refunds: Money;
  /** grossExpenses - refunds */
  netExpenses: Money;
  /** income - netExpenses */
  net: Money;
  essentialSpend: Money;
  discretionarySpend: Money;
  byCategory: CategoryTotal[];
  counted: number;
  excluded: {
    transfers: number;
    cardPayments: number;
    pending: number;
    superseded: number;
  };
  /** Transfer or card-payment legs that do not net to zero (a data problem). */
  unbalancedLinks: string[];
  /** Possible duplicates awaiting manual review; they are counted, not removed (ADR-0006). */
  unresolvedDuplicates: number;
}

/**
 * Monthly income and expense summary (docs/06 transaction logic):
 * - own-account transfers and card bill payments are not income or expense;
 * - a card purchase is the expense, so paying the card is not a second expense;
 * - refunds reduce spend in their category;
 * - pending items are not summed, and a pending item replaced by a posted one is never counted.
 */
export function summariseMonth(dataset: Dataset, month: string, isPartial = false): MonthSummary {
  const categories = new Map(dataset.categories.map((c) => [c.id, c]));
  const zero = Money.zero();
  let income = zero;
  let gross = zero;
  let refunds = zero;
  let counted = 0;
  const excluded = { transfers: 0, cardPayments: 0, pending: 0, superseded: 0 };
  const perCategory = new Map<string, Money>();
  const linkTotals = new Map<string, Money>();

  for (const t of dataset.transactions) {
    if (monthOf(t.postedDate) !== month) continue;
    if (t.supersededBy !== undefined) {
      excluded.superseded += 1;
      continue;
    }
    if (t.status === "pending") {
      excluded.pending += 1;
      continue;
    }
    if (t.kind === "transfer" || t.kind === "card_payment") {
      if (t.kind === "transfer") excluded.transfers += 1;
      else excluded.cardPayments += 1;
      if (t.linkId) linkTotals.set(t.linkId, (linkTotals.get(t.linkId) ?? zero).add(t.amount));
      continue;
    }
    const categoryId = t.categoryId as string;
    counted += 1;
    if (t.kind === "income") {
      income = income.add(t.amount);
    } else if (t.kind === "expense") {
      const spend = t.amount.negate();
      gross = gross.add(spend);
      perCategory.set(categoryId, (perCategory.get(categoryId) ?? zero).add(spend));
    } else {
      refunds = refunds.add(t.amount);
      perCategory.set(categoryId, (perCategory.get(categoryId) ?? zero).subtract(t.amount));
    }
  }

  const byCategory: CategoryTotal[] = [...perCategory.entries()]
    .map(([categoryId, amount]) => {
      const c = categories.get(categoryId);
      return {
        categoryId,
        name: c?.name ?? categoryId,
        group: c?.group ?? ("discretionary" as const),
        amount,
      };
    })
    .sort((a, b) => {
      const d = b.amount.compare(a.amount);
      return d !== 0 ? d : a.name.localeCompare(b.name);
    });

  const sumGroup = (group: Category["group"]) =>
    Money.sum(byCategory.filter((c) => c.group === group).map((c) => c.amount));
  const netExpenses = gross.subtract(refunds);

  return {
    month,
    label: monthLabel(month),
    isPartial,
    income,
    grossExpenses: gross,
    refunds,
    netExpenses,
    net: income.subtract(netExpenses),
    essentialSpend: sumGroup("essential"),
    discretionarySpend: sumGroup("discretionary"),
    byCategory,
    counted,
    excluded,
    unbalancedLinks: [...linkTotals.entries()].filter(([, v]) => !v.isZero()).map(([k]) => k),
    unresolvedDuplicates: dataset.unresolvedDuplicates.filter((d) => d.month === month).length,
  };
}

/** The last `count` months ending at the current IST month, oldest first; the last is partial. */
export function summariseRecentMonths(ctx: FinanceContext, count = 4): MonthSummary[] {
  const current = monthOf(istDate(ctx.now));
  return lastMonths(ctx.now, count).map((m) => summariseMonth(ctx.dataset, m, m === current));
}
