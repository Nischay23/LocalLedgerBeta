import { formatDate, daysBetween, istDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { allCardPositions } from "@/modules/finance/card";
import { evaluateSourceFreshness, type FinanceContext } from "@/modules/finance/context";
import type { Plan } from "@/modules/planning/plan";

export type BriefItem = {
  title: string;
  reason: string;
  source: string;
  link: string;
  action: string;
  level: "Needs you" | "Watch" | "Good to know";
};

// A read-only view of this workspace's records. No inferred market data or scheduled writes.
export function dailyBriefing(
  ctx: FinanceContext,
  plan: Pick<Plan, "budgets" | "reminders" | "budgetMonth" | "register">,
): BriefItem[] {
  const { dataset, now } = ctx;
  const today = istDate(now);
  const ranked: { priority: number; date: string; item: BriefItem }[] = [];
  const add = (priority: number, date: string, item: BriefItem) =>
    ranked.push({ priority, date, item });
  const due = (name: string, date: string, source: string, link: string, action: string) => {
    const days = daysBetween(today, date);
    if (days > 7) return;
    add(days < 0 ? 0 : days <= 1 ? 1 : 3, date, {
      level: days < 0 ? "Watch" : "Needs you",
      title: name + " · " + formatDate(date),
      reason:
        days < 0
          ? "The recorded date has passed. Check whether this is still outstanding."
          : days === 0
            ? "Due today. Check the latest status."
            : "Due in " + days + (days === 1 ? " day." : " days."),
      source,
      link,
      action,
    });
  };
  const reviews = new Map(plan.register.map((row) => ["manual/" + row.id, row.confirmedAt]));
  for (const item of dataset.obligations) {
    if (item.status !== "unpaid" || item.amount.isZero()) continue;
    const reviewed = reviews.get(item.id);
    const asOf = formatDate(istDate(item.confirmedAt));
    due(
      item.name + " · " + formatMoney(item.amount),
      item.dueDate,
      reviewed
        ? "As of " + asOf + " · Reviewed " + formatDate(istDate(reviewed))
        : item.source.label + " · " + asOf,
      item.kind === "insurance" ? "/protection" : item.kind === "emi" ? "/accounts#loan" : "/plan",
      "Review obligation",
    );
  }
  for (const item of dataset.plannedContributions) {
    if (item.kind !== "sip" || item.status !== "unpaid" || item.amount.isZero()) continue;
    due(
      item.name + " · " + formatMoney(item.amount),
      item.dueDate,
      "Planned SIP · " + formatDate(istDate(item.confirmedAt)),
      "/portfolio",
      "Check contribution",
    );
  }
  for (const card of allCardPositions(ctx)) {
    const s = card.statement;
    if (!s || card.unpaidStatement.isZero()) continue;
    const account = dataset.accounts.find((a) => a.id === card.accountId);
    due(
      (account?.name ?? "Card bill") + " · " + formatMoney(card.unpaidStatement),
      s.dueDate,
      "Statement · " + formatDate(s.statementDate),
      card.accountId.startsWith("statement/") ? "/imports" : "/accounts#card",
      "Review bill",
    );
  }
  for (const r of plan.reminders)
    due(r.label, r.due, "Saved reminder", "/jarvis", "Review reminder");
  for (const b of plan.budgets) {
    if (b.over)
      add(2, today, {
        title: b.category + " · " + b.spent + " spent",
        reason: "This is above your monthly limit of " + formatMoneyForLimit(b.limit) + ".",
        source: "Budget · " + formatDate(plan.budgetMonth + "-01"),
        link: "/plan",
        action: "Review budget",
        level: "Watch",
      });
  }
  for (const row of plan.register) {
    if (row.overlap)
      add(2, today, {
        level: "Needs you",
        title: row.details.name + " · possible overlap",
        reason: "Only the statement counts. Check for a duplicate account.",
        source: "Account register · " + formatDate(istDate(row.confirmedAt)),
        link: "/accounts",
        action: "Check account",
      });
    if (
      row.details.kind === "policy" &&
      row.details.renewal &&
      row.details.renewal !== row.details.due
    )
      due(
        row.details.name + " renewal",
        row.details.renewal,
        "Policy · " + formatDate(row.details.asOf),
        "/protection",
        "Check renewal",
      );
  }
  // Use the latest consolidated statement for each account. An upload timestamp
  // cannot make an old statement current. Leave unknown coverage explicit.
  for (const source of dataset.sources) {
    if (!source.id.startsWith("statement/") || source.connectionState !== "manual_import") continue;
    const check = evaluateSourceFreshness(source, ctx.policy, now);
    if (check.status === "fresh") continue;
    const end = check.observedAt ? istDate(check.observedAt) : null;
    const old = check.status === "stale" && !!check.ageDays;
    add(end ? 4 : 2, end ?? today, {
      level: "Watch",
      title: source.name + (old ? " · stale statement" : " · check statement"),
      reason: old
        ? "The statement is older than the " +
          check.maxAgeDays +
          "-day limit. Recent activity may be missing."
        : !end
          ? "Coverage is unresolved. Check the statement periods and balances before relying on totals."
          : check.status === "unconfigured"
            ? "There is no freshness limit for this source. Check the period before relying on totals."
            : "The statement ends in the future. Check its dates.",
      source: end ? "Statement ending " + formatDate(end) : "Import review",
      action: "Review imports",
      link: "/imports",
    });
  }
  return ranked
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        a.date.localeCompare(b.date) ||
        a.item.title.localeCompare(b.item.title),
    )
    .slice(0, 5)
    .map((x) => x.item);
}
function formatMoneyForLimit(limit: number) {
  return "₹" + limit.toLocaleString("en-IN");
}
