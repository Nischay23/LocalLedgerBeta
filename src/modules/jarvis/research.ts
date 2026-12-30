import type { FinanceContext } from "@/modules/finance/context";
import { answer } from "./private";
import type { Reply } from "./respond";

// Model vocabulary is deliberately separate from the executable finance tools.
export const questions = {
  trend: "Compare spending with the previous month",
  reserve: "How much can I spend?",
  commitments: "Summarise my obligations",
  targets: "What is my goal progress?",
  coverage: "Which sources are stale?",
  balance: "What is my net worth?",
  flows: "What was my cash flow last month?",
};
export type Lens = keyof typeof questions;
export const lenses: Record<Reply["topic"], Lens[]> = {
  planning: [],
  protection: [],
  expenses: ["trend", "commitments", "reserve", "targets"],
  income: ["flows", "targets", "reserve"],
  cashflow: ["trend", "reserve", "targets"],
  goals: ["reserve", "commitments", "flows"],
  investments: ["balance", "coverage", "targets"],
  worth: ["coverage", "flows", "targets"],
  purchase: ["commitments", "targets", "flows"],
  availability: ["commitments", "targets", "flows"],
  obligations: ["reserve", "flows", "targets"],
  freshness: ["balance", "reserve", "flows"],
  documents: [],
  budgets: [],
  clarify: [],
};
const rationale: Record<Lens, string> = {
  trend: "Check whether the recorded outflow changed across adjacent months.",
  reserve: "A positive balance alone does not account for reserved cash.",
  commitments: "Bill timing can change how much flexibility you have.",
  targets: "Planned savings compete with other uses of the same cash.",
  coverage: "Different observation dates can distort the picture.",
  balance: "Check the wider asset and debt picture alongside individual holdings.",
  flows: "Monthly income and spending help put recurring commitments in context.",
};
export function research(reply: Reply, ctx: FinanceContext, key: Lens) {
  if (!lenses[reply.topic].includes(key)) throw Error();
  const question =
    key === "trend" && reply.period ? "Compare spending for " + reply.period : questions[key];
  const detail = answer(question, ctx, reply);
  if (detail.topic === "clarify") return;
  const start = reply.evidence.length + 1;
  reply.evidence.push(...detail.evidence);
  reply.missing = [...new Set([...reply.missing, ...detail.missing])];
  const refs = detail.evidence.length
    ? " [" + start + (detail.evidence.length > 1 ? "–" + reply.evidence.length : "") + "]"
    : "";
  const text = rationale[key] + " " + detail.observation + refs;
  (reply.insights ??= []).push(text);
  reply.suggested ??= question;
  return text;
}
