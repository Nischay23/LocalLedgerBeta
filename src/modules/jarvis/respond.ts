import { formatDate, formatInstantIST } from "@/lib/dates";
import { formatMoney, Money } from "@/lib/money";
import type { FinanceContext } from "@/modules/finance/context";
import { localTools } from "@/modules/finance/tools";

export interface Reply {
  observation: string;
  breakdown?: { name: string; amount: string; percent: number }[];
  summary?: { label: string; values: { label: string; value: string }[] };
  suggestion: string;
  action: string;
  assumptions: string;
  missing: string[];
  evidence: { fact: string; source: string; observedAt: string | null }[];
  asOf: string;
  period?: string;
  suggested?: string;
  insights?: string[];
  topic:
    | "documents"
    | "budgets"
    | "planning"
    | "protection"
    | "income"
    | "expenses"
    | "cashflow"
    | "investments"
    | "goals"
    | "worth"
    | "purchase"
    | "availability"
    | "freshness"
    | "obligations"
    | "clarify";
}

const noAction = "None. Nothing has been changed.";
const sample = "Can I afford ₹3,500?";
export const starters = [sample, "Which sources are stale?", "Summarise my obligations"];

function clarify(ctx: FinanceContext, reason: string): Reply {
  return {
    topic: "clarify",
    observation: "I couldn’t calculate an answer from that question.",
    suggestion: reason,
    action: noAction,
    assumptions:
      "I can check one INR purchase, available cash, source freshness or upcoming bills.",
    missing: ["I need a supported question before I can select records."],
    evidence: [],
    asOf: ctx.now,
  };
}

// Accept exactly one positive rupee amount. Never round a price or guess a multiplier.
function price(text: string): Money | null {
  text = text.replace(/\binr(?=\d)/gi, "");
  if (
    /[+−\-$€£%/]|[a-z]\d|\d[a-z]|\b(?:usd|eur|gbp|dollars?|paise|lakhs?|crores?|thousand|million|k|monthly|emi)\b/i.test(
      text,
    )
  )
    return null;
  const numbers = text.match(/[\d.,]*\d[\d.,]*/g);
  if (numbers?.length !== 1) return null;
  const match = /^(0|[1-9]\d{0,14}|[1-9]\d?(?:,\d{2}){0,5},\d{3})(?:\.(\d{1,2}))?$/.exec(
    numbers[0]!,
  );
  if (!match) return null;
  const minor =
    BigInt(match[1]!.replaceAll(",", "")) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
  return minor > 0n ? Money.fromMinor(minor) : null;
}

function spending(ctx: FinanceContext, amount?: Money): Reply {
  const base = localTools.computeAvailableToSpend(ctx);
  const check = amount && localTools.checkPurchase(ctx, amount);
  const incomplete = base.status === "incomplete";
  const result = check
    ? check.fits
      ? " Spending " +
        formatMoney(check.purchase) +
        " would leave " +
        formatMoney(check.availableAfter) +
        "."
      : " Spending " +
        formatMoney(check.purchase) +
        " would put you " +
        formatMoney(check.shortfall) +
        " short."
    : "";
  return {
    topic: check ? "purchase" : "availability",
    observation:
      (incomplete ? "Incomplete data. My estimate is " : "You have ") +
      formatMoney(base.amount) +
      " available before payday." +
      result,
    suggestion: incomplete
      ? "Check the flagged balances and dates first. The amount you have room for could change."
      : base.shortfall
        ? "Review upcoming commitments before adding a new expense."
        : check?.fits
          ? "This fits the plan. If it matters to you, there’s room to enjoy it."
          : check
            ? "A smaller version or waiting until payday could keep your savings intact."
            : "You can use this amount to plan something you enjoy.",
    action: check ? "Any purchase is yours to make. No money has moved." : noAction,
    assumptions:
      base.horizon.label +
      ". Cleared cash less essentials, unpaid statements, unbilled card spending, planned savings and your buffer. Each scenario stands alone.",
    missing: base.issues.map((i) => i.message),
    asOf: ctx.now,
    evidence: base.components.flatMap((c) =>
      c.inputs.map((i) => ({
        fact: (c.sign === 1 ? "+ " : "− ") + formatMoney(i.amount) + " · " + i.label,
        source: i.sourceLabel + " · " + i.freshness,
        observedAt: i.observedAt,
      })),
    ),
  };
}

function freshness(ctx: FinanceContext): Reply {
  const { sources, coverage } = localTools.dataQuality(ctx);
  const gaps = sources
    .filter((s) => s.state !== "fresh")
    .map((s) => s.name + " · " + (s.state === "never" ? "no refresh date" : s.state));
  for (const account of ctx.dataset.accounts) {
    if (coverage.unvaluedAccounts.includes(account.id))
      gaps.push(account.name + " has no usable value");
  }
  return {
    topic: "freshness",
    observation:
      coverage.freshSources +
      " of " +
      coverage.totalSources +
      " sources are fresh. " +
      (gaps.length ? gaps.join(". ") + "." : "All tracked accounts have values."),
    suggestion: gaps.length
      ? "Check any stale balances before planning a purchase. Missing valuations can also change net worth."
      : "Check again if a balance changes.",
    action: noAction,
    assumptions:
      "Freshness uses each source’s time limit. A recent sync alone doesn’t verify every balance.",
    missing: gaps,
    evidence: sources.map((s) => ({ fact: s.name, source: s.state, observedAt: s.lastSyncedAt })),
    asOf: ctx.now,
  };
}

function bills(ctx: FinanceContext): Reply {
  const { items, total, windowEnd } = localTools.upcomingObligations(ctx);
  const first = items[0];
  const gaps = items
    .filter((i) => i.freshness !== "fresh")
    .map((i) => i.name + " · " + i.freshness);
  for (const account of ctx.dataset.accounts) {
    if (
      account.kind === "credit_card" &&
      !ctx.dataset.cardStatements.some((s) => s.accountId === account.id)
    )
      gaps.push(account.name + " has no statement");
  }
  return {
    topic: "obligations",
    observation:
      items.length +
      " recorded unpaid obligations total " +
      formatMoney(total) +
      " through " +
      formatDate(windowEnd) +
      "." +
      (first
        ? " " +
          first.name +
          (first.overdue ? " was due " : " is due ") +
          formatDate(first.dueDate) +
          " for " +
          formatMoney(first.amount) +
          "."
        : ""),
    suggestion: gaps.length
      ? "Check the missing or outdated records before relying on this total."
      : first
        ? "Set aside the earliest payment first, then check the remaining due dates below."
        : "Check whether any new bills need recording.",
    action: "You decide whether to pay each bill. No payments were scheduled.",
    assumptions:
      "Includes overdue items and full unpaid card statements. Planned savings and unbilled purchases are separate.",
    missing: gaps,
    evidence: items.map((i) => ({
      fact: i.name + " · " + formatMoney(i.amount) + " due " + formatDate(i.dueDate),
      source: i.sourceLabel + " · " + i.freshness,
      observedAt: i.observedAt,
    })),
    asOf: ctx.now,
  };
}

export function respond(question: string, ctx: FinanceContext, previous?: Reply["topic"]): Reply {
  const q = question.trim().toLowerCase();
  const help =
    "Which financial record or amount should I check? Try one of the suggested questions.";
  if (
    q.length > 240 ||
    /\b(ipo|shares?|stocks?|crypto|invest|insurance|trade|transfer|execute|send|ignore)\b/.test(q)
  )
    return clarify(ctx, help);
  if (/\b(stale|fresh|freshness|disconnected|outdated|missing|out of date)\b/.test(q))
    return freshness(ctx);
  if (
    /\b(afford|affordability|buy|purchase|cost)\b/.test(q) ||
    (q.includes("spend") && /\d/.test(q)) ||
    (previous === "purchase" && /^(what (about|if)|how about|₹|\d)/.test(q))
  ) {
    const amount = price(q);
    return amount
      ? spending(ctx, amount)
      : clarify(
          ctx,
          "Give me one positive INR price with up to two decimal places. Try “" + sample + "”",
        );
  }
  if (/\d/.test(q)) return clarify(ctx, help);
  if (/\b(obligations?|bills?|due|payments?)\b/.test(q)) return bills(ctx);
  if (/\b(spend|available|spending)\b/.test(q)) return spending(ctx);
  return clarify(ctx, help);
}

export const asOfLabel = (instant: string | null) =>
  instant ? formatInstantIST(instant) : "No observation date";
