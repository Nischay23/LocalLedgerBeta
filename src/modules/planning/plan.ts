import { projectRegister } from "../finance/register";
import { projectBrokers } from "../finance/broker";
import { addMonths, daysBetween, monthOf, istDate } from "@/lib/dates";
import { DEMO_NOW, DEMO_FRESHNESS_POLICY } from "@/lib/demo/config";
import { Money, divRound } from "@/lib/money";
import type { Dataset } from "@/modules/finance/schema";
import { latestSnapshot } from "@/modules/finance/context";
import { goalProgress } from "@/modules/finance/goals";
import { summariseMonth } from "@/modules/finance/cash-flow";
import { evaluateFreshness } from "@/modules/finance/freshness";
import { percent } from "@/modules/portfolio/returns";
import { cash, rupees, project, projectionLabel } from "./calculators";
import { budgetKey, emptyBook, extract, type Book } from "./contracts";
import { reviewCash } from "../finance/cash-review";

export function planning<T extends Dataset>(
  data: T,
  book: Book = emptyBook(),
  revision = 0,
  now: string = DEMO_NOW,
  scope = "",
) {
  const personal = projectRegister(data, book.register ?? [], now);
  projectBrokers(personal.data, book.brokers ?? []);
  const reviewed = reviewCash(personal.data, book.cash, scope);
  data = reviewed.data;
  const today = istDate(now);
  if (book.targets?.length) {
    const amount = (n: number) => Money.fromMinor(BigInt(n) * 100n);
    data = {
      ...data,
      goals: [
        ...data.goals,
        ...book.targets.map((g) => ({
          id: "personal/" + g.category,
          name: g.name ?? g.category[0]!.toUpperCase() + g.category.slice(1),
          category: g.category,
          targetAmount: amount(g.target),
          targetDate: g.due,
          allocated: amount(g.allocated),
          monthlyContributionTarget: amount(g.monthly),
          priority: 2 as const,
          lastReviewedAt: g.reviewed,
          source: { sourceType: "manual" as const, label: "Savings plan" },
        })),
      ],
    };
  }
  const settings = book.settings;
  const obligations = [...data.obligations];
  const policies = book.policies
    .map(({ document, paid, claims }) => {
      const p = extract(document)!;
      const days = daysBetween(today, p.renewal);
      const expired = p.maturity < today;
      // The controlled health schedule is the existing demo premium.
      const id = p.id === "health" ? "ob_ins" : "premium/" + p.id;
      const old = obligations.findIndex((o) => o.id === id);
      const item = {
        id,
        name: "Demo " + p.id + " premium",
        kind: "insurance" as const,
        amount: Money.fromMinor(rupees(p.premium)),
        dueDate: p.due,
        status: paid ? ("paid" as const) : ("unpaid" as const),
        essential: true,
        confirmedAt: now,
        source: { sourceType: "manual" as const, label: "Verified demo " + p.id + " schedule" },
      };
      if (old === -1) obligations.push(item);
      else obligations[old] = item;
      return { ...p, paid, claims, days, expired };
    })
    .sort((a, b) => a.days - b.days);
  const gaps = (["life", "health"] as const).map((id) => {
    const policy = policies.find((p) => p.id === id);
    const target = id === "life" ? settings.lifeTarget : settings.healthTarget;
    const active = policy && !policy.expired && policy.days >= 0;
    return {
      id,
      target,
      cover: active ? policy.cover : null,
      gap: active ? Math.max(0, target - policy.cover) : null,
    };
  });
  const period = addMonths(monthOf(today), -1);
  const month = summariseMonth(data, period);
  const budgetMonth = monthOf(today);
  const current = summariseMonth(data, budgetMonth, true);
  const budgets = (book.budgets ?? []).map(({ category, limit }) => {
    const spent = Money.sum(
      current.byCategory
        .filter((c) => budgetKey(c.name) === budgetKey(category))
        .map((c) => c.amount),
    ).amountMinor;
    return {
      category,
      limit,
      spent: cash(spent),
      left: cash(rupees(limit) - spent),
      over: spent > rupees(limit),
    };
  });
  const loans = data.accounts.filter((a) => a.kind === "loan");
  const single = loans.length === 1 ? loans[0] : undefined;
  const loan = single ? latestSnapshot(data, single.id) : undefined;
  const emi = obligations.find(
    (o) => o.kind === "emi" && o.id === (single?.id === "a_loan" ? "ob_emi" : single?.id),
  );
  const warnings: string[] = [];
  if (!data.goals.some((g) => g.category === "emergency"))
    warnings.push("No emergency allocation recorded.");
  if (!data.goals.some((g) => g.category === "retirement"))
    warnings.push(
      "No retirement allocation recorded. The projection assumes a zero starting balance.",
    );
  if (loans.length > 1)
    warnings.push(
      "Multiple loans are included in debt. Payoff needs a separate EMI and rate for each loan.",
    );
  else if (!loan?.value || !emi) warnings.push("Missing outstanding loan balance or EMI.");
  else if (
    evaluateFreshness(loan.observedAt, loan.freshnessKind, DEMO_FRESHNESS_POLICY, now).status !==
    "fresh"
  )
    warnings.push("Review the dated loan balance.");
  if (month.unresolvedDuplicates || month.unbalancedLinks.length)
    warnings.push(
      "Review possible duplicates or unmatched payments before using the savings rate.",
    );
  if (month.income.amountMinor <= 0n)
    warnings.push("No positive recorded income for the savings rate.");
  for (const source of data.sources)
    if (source.id.startsWith("statement/") && source.note) warnings.push(source.note);
  const goals = goalProgress({ dataset: data, policy: DEMO_FRESHNESS_POLICY, now }).map((g) => {
    const end =
      g.monthsRemaining !== null && g.monthsRemaining <= 1200
        ? project(
            g.goal.allocated.amountMinor,
            g.goal.monthlyContributionTarget.amountMinor,
            g.monthsRemaining,
            0,
          )
        : null;
    if (g.reviewFreshness !== "fresh") warnings.push(g.goal.name + " needs a fresh review.");
    return {
      id: g.goal.id,
      category: g.goal.category,
      name: g.goal.name,
      progress: g.progressBp,
      status: g.status,
      target: cash(g.goal.targetAmount.amountMinor),
      allocated: cash(g.goal.allocated.amountMinor),
      due: g.goal.targetDate,
      projection: end === null ? null : cash(end),
      projectionDisplay: end === null ? null : projectionLabel(end),
      monthly: g.requiredMonthly ? cash(g.requiredMonthly.amountMinor) : null,
    };
  });
  const inputs = {
    emergency:
      data.goals.find((g) => g.category === "emergency")?.allocated.amountMinor.toString() ?? null,
    retirement: String(
      Money.sum(data.goals.filter((g) => g.category === "retirement").map((g) => g.allocated))
        .amountMinor,
    ),
    loan: loan?.value?.amountMinor.toString() ?? null,
    emi: emi?.amount.amountMinor.toString() ?? null,
  };
  const plan = {
    register: personal.records,
    brokers: book.brokers ?? [],
    ownerSince: book.ownerSince ?? null,
    cash: reviewed.cash,
    revision,
    journal: book.journal ?? [],
    targets: book.targets ?? [],
    settings,
    reminders: [...(book.reminders ?? [])].sort((a, b) => a.due.localeCompare(b.due)),
    actionLog: book.actionLog ?? [],
    undoId:
      book.inverse && book.actionLog?.at(-1)?.revision === revision
        ? book.actionLog.at(-1)!.id
        : null,
    budgetMonth,
    budgets,
    budgetOptions: [...new Set(current.byCategory.map((c) => c.name))],
    inputs,
    policies,
    gaps,
    goals,
    period,
    warnings: [...new Set(warnings)],
    loanDate: loan?.observedAt ?? null,
    premiums: obligations
      .filter((o) => o.kind === "insurance" && o.status === "unpaid")
      .map((o) => ({
        name: o.name,
        due: o.dueDate,
        amount: cash(o.amount.amountMinor),
        observedAt: o.confirmedAt,
      })),
    savings:
      month.income.amountMinor > 0n
        ? percent(divRound(month.net.amountMinor * 10000n, month.income.amountMinor))
        : null,
    income: cash(month.income.amountMinor),
    expenses: cash(month.netExpenses.amountMinor),
  };
  return { ...data, obligations, plan };
}
export type Plan = ReturnType<typeof planning>["plan"];
