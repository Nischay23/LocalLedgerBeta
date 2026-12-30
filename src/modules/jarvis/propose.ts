import { formatDate, istDate } from "@/lib/dates";
import { formatMoney, Money } from "@/lib/money";
import { journalMinor } from "../finance/journal";
import { budgetKey, changePlan, planningSchema, type Book } from "../planning/contracts";
import type { Draft } from "./action-contracts";

function amount(n: number) {
  return formatMoney(Money.fromMinor(BigInt(n) * 100n));
}
const when = (date: string) => formatDate(date);
function describe(row: {
  description: string;
  date: string;
  category: string;
  amount: string;
  kind: string;
}) {
  return [
    when(row.date),
    row.description,
    row.category,
    formatMoney(Money.fromMinor(journalMinor(row))),
  ].join(" · ");
}
function describeGoal(g: NonNullable<Book["targets"]>[number]) {
  return (
    (g.name ? g.name + " (" + g.category + ")" : g.category) +
    " · target " +
    amount(g.target) +
    " by " +
    when(g.due) +
    " · saved " +
    amount(g.allocated) +
    " · monthly " +
    amount(g.monthly)
  );
}
// The only input is an explicit form. No message text, imported field or model
// output can construct a call to the write endpoint.
export function propose(book: Book, revision: number, d: Draft, now: string, id: string) {
  const today = istDate(now);
  const next = structuredClone(book);
  const log = next.actionLog ?? [];
  const last = log.at(-1);
  const inverse = next.inverse;
  delete next.inverse;
  let before = "",
    after = "";
  if (d.type === "expense") {
    if (
      d.date > today ||
      next.journal?.some(
        (r) => !r.supersededBy && r.date === d.date && journalMinor(r) === journalMinor(d),
      )
    )
      return null;
    const plan = changePlan(next, { ...d, type: "record" });
    const row = plan?.journal?.at(-1);
    if (!plan || !row) return null;
    next.journal = plan.journal!;
    before = "No new entry";
    after = describe(row) + (next.cash ? " · cash review will expire" : "");
    delete next.cash;
    next.inverse = { type: "expense", id: row.id };
  } else if (d.type === "category") {
    const row = next.journal?.find((r) => r.id === d.id && !r.supersededBy);
    if (!row || row.category === d.category) return null;
    before = describe(row);
    next.inverse = { type: "category", id: row.id, category: row.category };
    row.category = d.category;
    after = describe(row);
  } else if (d.type === "budget") {
    const prior = next.budgets?.find((b) => budgetKey(b.category) === budgetKey(d.category));
    const plan = changePlan(next, d);
    if (!plan?.budgets) return null;
    const category = prior?.category ?? d.category;
    before = prior ? category + " · " + amount(prior.limit) + " monthly" : "No existing limit";
    after = category + " · " + amount(d.limit) + " monthly";
    next.budgets = plan.budgets;
    next.inverse = { type: "budget", category, limit: prior?.limit ?? null };
  } else if (d.type === "goal") {
    if (d.goal.due < today || next.targets?.some((g) => g.category === d.goal.category))
      return null;
    const goal = { ...d.goal, reviewed: now };
    before = "No saved goal in this category";
    after = describeGoal(goal);
    (next.targets ??= []).push(goal);
    next.inverse = { type: "goal", category: d.goal.category };
  } else if (d.type === "reminder") {
    if (
      d.due < today ||
      next.reminders?.some((r) => budgetKey(r.label) === budgetKey(d.label) && r.due === d.due)
    )
      return null;
    before = "No matching reminder";
    after = d.label + " · " + when(d.due) + " · in app only";
    (next.reminders ??= []).push({ id, label: d.label, due: d.due });
    next.inverse = { type: "reminder", id };
  } else {
    if (!inverse || !last || last.id !== d.id || last.revision !== revision) return null;
    switch (inverse.type) {
      case "expense":
      case "category": {
        const row = next.journal?.find((r) => r.id === inverse.id && !r.supersededBy);
        if (!row) return null;
        before = describe(row);
        if (inverse.type === "expense") {
          next.journal = next.journal!.filter((r) => r.id !== row.id);
          after = "Remove entry · any expired cash review stays expired";
        } else {
          row.category = inverse.category;
          after = describe(row);
        }
        break;
      }
      case "budget": {
        const prior = next.budgets?.find((b) => b.category === inverse.category);
        if (!prior) return null;
        before = prior.category + " · " + amount(prior.limit) + " monthly";
        const plan = changePlan(next, inverse);
        if (!plan?.budgets) return null;
        next.budgets = plan.budgets;
        after =
          inverse.limit === null
            ? "Remove limit"
            : prior.category + " · " + amount(inverse.limit) + " monthly";
        break;
      }
      case "goal": {
        const goal = next.targets?.find((g) => g.category === inverse.category);
        if (!goal) return null;
        before = describeGoal(goal);
        after = "Remove goal";
        next.targets = next.targets!.filter((g) => g.category !== inverse.category);
        break;
      }
      case "reminder": {
        const reminder = next.reminders?.find((r) => r.id === inverse.id);
        if (!reminder) return null;
        before = reminder.label + " · " + when(reminder.due);
        after = "Remove reminder";
        next.reminders = next.reminders!.filter((r) => r.id !== inverse.id);
        break;
      }
    }
  }
  next.actionLog = [...log, { id, at: now, revision: revision + 1, kind: d.type }].slice(-100);
  const checked = planningSchema.safeParse(next);
  return checked.success ? { before, after, next: checked.data } : null;
}
