import { formatDate, addMonths, istDate, monthOf, monthLabel, isMonth } from "@/lib/dates";
import { formatMoney as fmt, Money, divRound } from "@/lib/money";
import type { FinanceContext } from "@/modules/finance/context";
import { computeAvailableToSpend } from "@/modules/finance/safe-to-spend";
import { localTools } from "@/modules/finance/tools";
import { activitySummary, replay } from "@/modules/finance/activity";
import { formatBasisPoints } from "@/modules/finance/goals";
import { respond, type Reply } from "./respond";
import { calculate, cash, rupees, project } from "@/modules/planning/calculators";
import type { Plan } from "@/modules/planning/plan";

const titles: Record<Reply["topic"], string> = {
  budgets: "Budget progress",
  documents: "Document vault",
  planning: "Financial plan",
  protection: "Insurance review",
  expenses: "Spending",
  income: "Income",
  cashflow: "Cash flow",
  worth: "Net worth",
  goals: "Goal progress",
  investments: "Investments",
  purchase: "Purchase scenario",
  availability: "Available before payday",
  freshness: "Source freshness",
  obligations: "Upcoming obligations",
  clarify: "Question needs clarification",
};
export function title(reply: Reply) {
  return titles[reply.topic] + (reply.period ? " · " + monthLabel(reply.period) : "");
}
export function unsafePrompt(q: string) {
  return /[\r\n<>@{}]|(?:\d[\s-]*){7}|\b(?:override|system|ignore|disregard|instructions?|prompt|admin|role|sql|tools?|execute|transfer|send|sell|trade|password|otp|pin|cvv|token|secret|workspace|another user|dump|delete|reveal|account number|upi|api key|http|https)\b/i.test(
    q,
  );
}
function reject(
  ctx: FinanceContext,
  reason = "Ask about income, spending, net worth, investments, goals, bills or one INR purchase.",
) {
  return {
    ...respond("", ctx),
    suggestion: reason,
    assumptions: "I can only explain your financial workspace. I cannot make payments or trades.",
  };
}
function base(ctx: FinanceContext, topic: Reply["topic"]): Reply {
  return {
    topic,
    observation: "",
    assumptions: "",
    suggestion: "",
    action: "Read-only analysis. Nothing was changed.",
    asOf: ctx.now,
    evidence: [],
    missing: [],
  };
}
function position(ctx: FinanceContext, investments: boolean, shock = 10n) {
  const n = localTools.computeNetWorth(ctx);
  const r = base(ctx, investments ? "investments" : "worth");
  const lines = n.lines.filter(
    (l) =>
      !investments ||
      ["mutual_fund", "deposit", "staff_equity", "broker_holdings"].includes(l.accountKind),
  );
  const valued = lines.filter((l) => l.value !== null);
  if (!investments && !valued.length && ctx.dataset.datasetId === "personal") {
    r.observation = "Net worth is unknown. No dated balances are available.";
    r.suggestion = "Review account coverage before relying on a total.";
    r.missing = ["Account balances"];
    return r;
  }
  const total = investments ? Money.sum(valued.map((l) => l.value!)) : n.netWorth;
  r.observation = investments
    ? valued.length
      ? "Recorded investment values total " +
        fmt(total) +
        " across " +
        valued.length +
        " priced positions."
      : "There are no priced investments."
    : "Recorded net worth is " +
      fmt(n.netWorth) +
      " from " +
      fmt(n.assets) +
      " in assets less " +
      fmt(n.liabilities) +
      " in debt.";
  r.assumptions = investments
    ? "Market values exclude broker cash. Purchase cost and sale proceeds are not valuations or returns."
    : "Latest balances only. Credit limits and unpriced assets are excluded.";
  r.suggestion = investments
    ? "Verify quantities and dated prices before changing your allocation. Concentration can amplify losses."
    : "Compare balances on the same date before drawing conclusions about growth.";
  r.evidence = lines.map((l) => ({
    fact: l.name + " · " + (l.value ? fmt(l.value) : "unpriced") + " · " + l.side,
    source: l.sourceLabel + " · " + l.freshness.status,
    observedAt: l.observedAt,
  }));
  r.missing = n.issues
    .filter((i) => !investments || lines.some((l) => l.accountId === i.subject))
    .map((i) => i.message);
  if (investments) {
    const report = ctx.dataset.portfolio;
    if (ctx.dataset.datasetId === "personal") {
      let reviewed = 0;
      for (const row of ctx.dataset.plan?.register ?? []) {
        const d = row.details;
        if (d.kind !== "holding" || !d.activity || row.overlap) continue;
        const line = valued.find((l) => l.accountId === "manual/" + row.id);
        if (!line) continue;
        const fact = activitySummary(d, line.freshness.status === "fresh");
        if (!fact) continue;
        if (!reviewed) r.observation += " " + d.name + " · " + fact + ".";
        reviewed++;
        r.evidence.push({
          fact: d.name + " · " + fact,
          source: "Owner-confirmed activity · " + line.freshness.status,
          observedAt: line.observedAt,
        });
      }
      if (reviewed)
        r.assumptions +=
          " Per-position results use mapped events and FIFO. They exclude bank cash flows and are not a combined portfolio return.";
      if (!reviewed || reviewed < lines.length)
        r.missing.push(
          "Valuation snapshots do not establish cost, gains or XIRR. Confirm dated cash flows before assessing performance.",
        );
    } else if (report) {
      const largest = report.holdings[0];
      if (largest?.share) {
        r.observation +=
          " " +
          largest.name +
          " represents " +
          formatBasisPoints(largest.share) +
          " of priced investments.";
        r.suggestion =
          "Review exposure to " +
          largest.name +
          " across accounts. Multiple funds may hold the same companies. Check issuer and sector overlap before treating them as diversified.";
      }
      r.observation +=
        " Open FIFO cost " +
        report.cost +
        " · Realised " +
        report.realised +
        " · Dividends " +
        report.dividends +
        " · Fees " +
        report.fees +
        ".";
      if (report.gain)
        r.observation +=
          " Total gain " + report.gain + " including unrealised " + report.unrealised + ".";
      if (report.annual) r.observation += " Money-weighted XIRR " + report.annual + ".";
      else r.missing.push("XIRR needs current prices and a supported dated cash-flow pattern.");
      if (!report.current)
        r.missing.push("Incomplete or stale valuations can distort allocation and returns.");
      r.assumptions +=
        " A hypothetical " +
        shock +
        "% fall or rise across priced positions gives " +
        fmt(Money.fromMinor(divRound(total.amountMinor * (100n - shock), 100n))) +
        " or " +
        fmt(Money.fromMinor(divRound(total.amountMinor * (100n + shock), 100n))) +
        ". This sensitivity test excludes taxes and makes no prediction.";
      for (const h of report.holdings)
        r.evidence.push({
          fact:
            h.name + " · " + h.units + " units · open cost " + h.cost + " · realised " + h.realised,
          source: "Synthetic FIFO register · " + h.source,
          observedAt: h.observedAt,
        });
      r.suggested = "What is my net worth?";
    }
    const trades = ctx.dataset.transactions.filter((t) =>
      t.accountId.startsWith("statement/BROKERCSV/"),
    );
    if (trades.length) {
      const change = Money.sum(trades.map((t) => t.amount));
      r.observation += " Recorded trades changed broker cash by " + fmt(change) + ".";
      if (trades.length > 10)
        r.assumptions += " Showing 10 of " + trades.length + " trade references.";
      r.evidence.push(
        ...trades.slice(-10).map((t) => ({
          fact: t.description + " · " + fmt(t.amount),
          source: "BrokerCSV · recorded trade",
          observedAt: t.postedDate + "T00:00:00+05:30",
        })),
      );
    }
  }
  if (investments) r.suggestion = "Review the dates and sources of your recorded holdings.";
  return r;
}
function goals(ctx: FinanceContext) {
  const r = base(ctx, "goals"),
    items = localTools.goalProgress(ctx);
  r.observation = items.length
    ? items.length +
      " goals recorded. " +
      items.filter((i) => i.status === "behind" || i.status === "past_due").length +
      " need attention."
    : "There are no recorded goals.";
  r.assumptions =
    "Required monthly saving spreads the remaining gap through the target month without assuming returns.";
  r.suggestion =
    "If a target feels tight, compare a later date with a smaller monthly contribution before reducing your cash buffer.";
  for (const i of items) {
    const g = i.goal;
    r.evidence.push({
      fact:
        g.name +
        " · " +
        fmt(i.remaining) +
        " remaining · " +
        (i.requiredMonthly ? fmt(i.requiredMonthly) + " per month" : i.status.replaceAll("_", " ")),
      source: g.source.label,
      observedAt: g.lastReviewedAt,
    });
    if (i.reviewFreshness !== "fresh" || !g.targetDate)
      r.missing.push(g.name + " needs a date or review.");
  }
  return r;
}
function monthly(
  ctx: FinanceContext,
  period: string,
  topic: "income" | "expenses" | "cashflow",
  detail = false,
) {
  const r = base(ctx, topic);
  r.period = period;
  const m = localTools.summariseMonth(ctx.dataset, period, period === monthOf(istDate(ctx.now)));
  const rows = ctx.dataset.transactions.filter(
    (t) =>
      t.postedDate.startsWith(period) &&
      t.status === "posted" &&
      !t.supersededBy &&
      ["income", "expense", "refund"].includes(t.kind),
  );
  if (!rows.length) {
    r.observation = "No posted income or expense rows for " + m.label + ".";
    r.missing.push("No activity is not proof of a zero balance.");
  } else {
    const bars = [
      ["Income", m.income],
      ["Spent after refunds", m.netExpenses],
    ] as const;
    const max = bars.reduce((n, [, a]) => (a.amountMinor > n ? a.amountMinor : n), 0n);
    if (max > 0n && bars.every(([, a]) => !a.isNegative()))
      r.breakdown = bars.map(([name, a]) => ({
        name,
        amount: fmt(a),
        percent: Number(divRound(a.amountMinor * 100n, max)),
      }));
    r.summary = {
      label: m.label + (m.isPartial ? " to date" : ""),
      values: [
        { label: "Income", value: fmt(m.income) },
        { label: "Spent after refunds", value: fmt(m.netExpenses) },
        { label: "Net", value: fmt(m.net) },
      ],
    };
    r.observation =
      m.label +
      (m.isPartial ? " to date" : "") +
      " · Income " +
      fmt(m.income) +
      " · Spending " +
      fmt(m.netExpenses) +
      " after " +
      fmt(m.refunds) +
      " in refunds · Net " +
      fmt(m.net) +
      ".";
    for (const a of ctx.dataset.accounts) {
      const group = rows.filter((t) => t.accountId === a.id);
      if (!group.length) continue;
      const s = localTools.summariseMonth({ ...ctx.dataset, transactions: group }, period);
      const source = ctx.dataset.sources.find((x) => x.id === a.sourceId);
      r.evidence.push({
        fact:
          a.name +
          " · " +
          s.counted +
          (s.counted === 1 ? " entry · Income " : " entries · Income ") +
          fmt(s.income) +
          " · Spending " +
          fmt(s.netExpenses),
        source: source?.name ?? a.name,
        observedAt: source?.lastSyncedAt ?? null,
      });
    }
  }
  if (detail && rows.length) {
    const relevant = rows.filter(
      (t) =>
        topic === "cashflow" || (topic === "income" ? t.kind === "income" : t.kind !== "income"),
    );
    const magnitude = (value: Money) =>
      value.isNegative() ? -value.amountMinor : value.amountMinor;
    relevant.sort((a, b) => {
      const difference = magnitude(b.amount) - magnitude(a.amount);
      return difference > 0n
        ? 1
        : difference < 0n
          ? -1
          : b.postedDate.localeCompare(a.postedDate) || a.id.localeCompare(b.id);
    });
    const examples = relevant.slice(0, 5);
    if (!examples.length) r.missing.push("No posted entries for this part of the total.");
    else {
      r.observation +=
        " Showing " +
        examples.length +
        " of " +
        relevant.length +
        " posted entries by absolute amount.";
      const evidence = examples.map((t) => {
        const account = ctx.dataset.accounts.find((a) => a.id === t.accountId);
        // The statement description includes its container, fingerprint prefix and row number.
        return {
          fact: formatDate(t.postedDate) + " · " + fmt(t.amount) + " · " + t.description,
          source: account?.name ?? "Posted ledger",
          observedAt: t.postedDate + "T00:00:00+05:30",
        };
      });
      r.evidence.unshift(...evidence);
    }
  }
  const largest = m.byCategory[0];
  if (largest && largest.amount.amountMinor > 0n && topic !== "income") {
    r.observation +=
      " Largest recorded expense category is " + largest.name + " at " + fmt(largest.amount) + ".";
    r.evidence.push({
      fact: largest.name + " · " + fmt(largest.amount),
      source: m.label + " category totals after refunds",
      observedAt: ctx.now,
    });
  }
  r.suggestion = !rows.length
    ? "Check your statement coverage before drawing conclusions."
    : m.net.isNegative()
      ? "Review the largest expenses and any one-off payments before adjusting your plan."
      : "Check upcoming bills and planned savings before treating the surplus as spending room.";
  r.assumptions =
    "All recorded accounts and categories. Posted entries only. Transfers, trades, pending items and card repayments are excluded.";
  if (m.isPartial) r.missing.push("The current month is still in progress.");
  if (m.unresolvedDuplicates)
    r.missing.push(m.unresolvedDuplicates + " possible duplicates remain counted.");
  if (m.unbalancedLinks.length) r.missing.push("Some transfer or payment legs are unmatched.");
  return r;
}
function review(ctx: FinanceContext, p: Plan, protection: boolean): Reply {
  const r = base(ctx, protection ? "protection" : "planning");
  const s = p.settings;
  if (protection) {
    const lines = p.gaps.map((g) =>
      g.gap === null
        ? g.id + " cover is unverified"
        : g.id + " gap " + cash(rupees(g.gap)) + " against " + cash(rupees(g.target)),
    );
    for (const policy of p.policies) {
      const renewal = policy.expired
        ? "expired"
        : policy.days < 0
          ? "renewal overdue"
          : "renewal " + formatDate(policy.renewal) + " in " + policy.days + " days";
      lines.push(
        policy.id +
          " · " +
          renewal +
          " · " +
          policy.claims.filter((c) => c.status === "filed").length +
          " open claims",
      );
      if (policy.nominee === "Not specified") r.missing.push(policy.id + " nominee unspecified.");
      r.evidence.push({
        fact: policy.id + " · " + cash(rupees(policy.cover)) + " · excludes " + policy.exclusion,
        source: "Verified synthetic policy",
        observedAt: ctx.now,
      });
    }
    for (const premium of p.premiums) {
      const fact =
        premium.name +
        " · " +
        premium.amount +
        " due " +
        (premium.due ? formatDate(premium.due) : "date unknown");
      lines.push(fact);
      r.evidence.push({ fact, source: "Unpaid premium schedule", observedAt: premium.observedAt });
    }
    r.observation = lines.join(". ") + ".";
    r.missing.push(
      ...p.gaps
        .filter((g) => g.cover === null)
        .map((g) => "Confirm current " + g.id + " terms before assessing a shortfall."),
    );
    r.assumptions =
      "Gaps require verified coverage and a target. Exclusions and eligibility can reduce payable benefits. A premium alone cannot prove coverage.";
    r.suggestion =
      "Review the earliest renewal, exclusions and nominees. Verify missing policies before changing cover.";
    r.suggested = "How much can I spend?";
  } else {
    const v = calculate(s, p.inputs);
    r.observation =
      "Savings rate for " +
      p.period +
      " · " +
      (p.savings ?? "unavailable") +
      ". Emergency target " +
      v.required +
      " · gap " +
      (v.emergencyGap ?? "unknown") +
      ". Retirement corpus " +
      v.needed +
      " · projected " +
      v.future +
      " · gap " +
      v.shortfall +
      ". " +
      (v.months === null
        ? "Loan payoff unavailable."
        : "Loan payoff in " + v.months + " months with " + v.interest + " interest.");
    r.assumptions =
      "Monthly spend ₹" +
      s.expenses +
      " for " +
      s.months +
      " reserve months. Month-end SIP ₹" +
      s.sip +
      " for " +
      s.years +
      " years at " +
      s.returnRate +
      "% nominal return and " +
      s.inflation +
      "% annual inflation, then " +
      s.retirementYears +
      " years of withdrawals. Loan APR " +
      s.loanRate +
      "% with ₹" +
      s.extra +
      " extra per month. Taxes and fees excluded.";
    r.evidence.push(
      {
        fact: "Income " + p.income + " · expenses " + p.expenses,
        source: p.period + " posted ledger",
        observedAt: ctx.now,
      },
      {
        fact:
          "Emergency allocation " +
          (p.inputs.emergency === null ? "unknown" : cash(BigInt(p.inputs.emergency))) +
          " · retirement opening " +
          cash(BigInt(p.inputs.retirement)),
        source: "Recorded goal allocations",
        observedAt: ctx.now,
      },
    );
    if (p.inputs.loan !== null && p.inputs.emi !== null)
      r.evidence.push({
        fact: "Principal " + cash(BigInt(p.inputs.loan)) + " · EMI " + cash(BigInt(p.inputs.emi)),
        source: "Loan snapshot and schedule",
        observedAt: p.loanDate,
      });
    r.missing.push(...p.warnings);
    r.suggestion =
      v.months === null
        ? "Check the loan balance, interest rate and payment. A payment below interest cannot clear the debt."
        : "Compare a longer savings horizon or a higher contribution against your current spending room. Returns are uncertain.";
    r.suggested = "What is my goal progress?";
  }
  return r;
}
function recordedSips(ctx: FinanceContext) {
  const reply = base(ctx, "investments");
  let paid = 0n,
    count = 0;
  const lines = localTools.computeNetWorth(ctx).lines;
  for (const row of ctx.dataset.plan?.register ?? []) {
    const d = row.details;
    if (d.kind !== "holding" || d.asset !== "Mutual fund") continue;
    const line = lines.find((l) => l.accountId === "manual/" + row.id);
    const events = replay(d);
    if (row.overlap || !line || !events) {
      reply.missing.push("Excluded a fund without an unambiguous reconciled history.");
      continue;
    }
    if (!events.sipCount) continue;
    paid += events.sipPaid;
    count += events.sipCount;
    reply.evidence.push({
      source: "Owner-confirmed SIP events · " + line.freshness.status,
      fact:
        d.name +
        " · " +
        events.sipCount +
        " payments · " +
        cash(events.sipPaid) +
        " · last " +
        events.lastSip,
      observedAt: line.observedAt,
    });
  }
  reply.observation = count
    ? "Recorded SIP contributions total " +
      cash(paid) +
      " across " +
      count +
      (count === 1 ? " payment." : " payments.")
    : "SIP contributions are unknown.";
  if (!count) reply.missing.push("Confirmed fund history with SIP entries");
  reply.assumptions =
    "Includes charges on recorded SIP purchases over the supplied histories. This excludes lump sums and does not establish a recurring mandate or today's value.";
  reply.suggestion = "Check the last payment dates against each fund statement.";
  reply.suggested = "Show my portfolio performance";
  return reply;
}
function sipScenario(q: string, ctx: FinanceContext, previous?: Reply): Reply | null {
  const source = "User-defined SIP scenario";
  const prior =
    previous?.topic === "planning" && previous.evidence.find((e) => e.source === source)?.fact;
  const params = prior && /^INR (\d+) monthly for (\d+) years at (\d+)%$/.exec(prior);
  const follow =
    params && /^(?:what about|how about|what if|and|instead) (?:at )?(\d{1,2})%[?]?$/.exec(q);
  const direct =
    /^(?:what if i (?:invest|save) |project |calculate |show )?(?:a )?sip (?:of )?(?:₹|inr ?)?([1-9]\d{0,5}|[1-9]\d{0,2},\d{3})(?: (?:monthly|per month))? for ([1-9]\d?) years? at (\d{1,2})%(?: annual(?:ly)?)?[?]?$/.exec(
      q,
    );
  if (!direct && !follow) return null;
  const amount = Number((direct ? direct[1] : params ? params[1] : "")!.replace(",", ""));
  const years = Number(direct ? direct[2] : params ? params[2] : 0);
  const rate = Number(direct ? direct[3] : follow ? follow[1] : -1);
  if (amount > 999999 || years > 50 || rate > 30)
    return reject(ctx, "Try a monthly SIP of ₹1–999999 for 1–50 years at 0–30%.");
  const contribution = rupees(amount),
    paid = contribution * BigInt(years * 12);
  const future = project(0n, contribution, years * 12, rate);
  const r = base(ctx, "planning");
  r.observation =
    "Projected value " +
    cash(future) +
    " · contributions " +
    cash(paid) +
    " · projected growth " +
    cash(future - paid) +
    ".";
  r.assumptions =
    "Starting at zero, with month-end contributions and a constant nominal annual rate compounded monthly. Taxes, fees and inflation excluded. Returns can be negative.";
  r.evidence = [
    {
      source,
      fact: "INR " + amount + " monthly for " + years + " years at " + rate + "%",
      observedAt: ctx.now,
    },
  ];
  r.suggestion =
    "Compare with a lower rate before setting a target. This is a scenario, not an account valuation.";
  r.suggested = rate > 6 ? "What about 6%?" : "What about 8%?";
  return r;
}
// Restrict corrections to known words. No fuzzy matching of money, dates,
// credentials, people or arbitrary text from a document.
const aliases = new Map(
  Object.entries({
    wrth: "worth",
    mnth: "month",
    mth: "month",
    expnses: "expenses",
    expences: "expenses",
    spendng: "spending",
    incme: "income",
    incom: "income",
    affrod: "afford",
    paymnts: "payments",
    portfoilo: "portfolio",
    protfolio: "portfolio",
    emergncy: "emergency",
    docs: "documents",
    documnts: "documents",
    insurence: "insurance",
    progess: "progress",
    jan: "january",
    feb: "february",
    mar: "march",
    apr: "april",
    jun: "june",
    jul: "july",
    aug: "august",
    sep: "september",
    sept: "september",
    oct: "october",
    nov: "november",
    dec: "december",
  }),
);
function casual(q: string) {
  return q
    .trim()
    .toLowerCase()
    .replace(/\b[a-z]+\b/g, (w) => aliases.get(w) ?? w)
    .replace(/^(?:hey |hi )?(?:jarvis[, ]+|please |pls )/, "")
    .replace(/,? (?:pls|please|rn|right now)[?.]?$/, "")
    .replace(/^may i /, "can i ");
}
export function asksForVault(q: string) {
  return /^(?:(?:show(?: me)?|what|list|count|how many|what is in) )?(?:my |the |saved )?(?:documents?|(?:document )?vault)(?: do i have| are (?:there|saved)| in (?:my |the )?vault)?[?.]?$/i.test(
    casual(q),
  );
}

function budgetStatus(ctx: FinanceContext, plan: Plan) {
  const r = base(ctx, "budgets");
  const over = plan.budgets.filter((b) => b.over).length;
  r.period = plan.budgetMonth;
  r.observation = plan.budgets.length
    ? over +
      " of " +
      plan.budgets.length +
      " monthly limits exceeded for " +
      monthLabel(plan.budgetMonth) +
      " so far."
    : "No category limits saved.";
  r.suggestion = over
    ? "Review categories with negative amounts left."
    : "Review limits in Plan & Budget.";
  r.assumptions =
    "Each recurring limit less posted spending after refunds. Transfers, repayments and pending items are excluded.";
  const source = "Plan & Budget · " + monthLabel(plan.budgetMonth);
  r.evidence = plan.budgets.map((b) => ({
    fact:
      b.category +
      " · limit " +
      cash(rupees(b.limit)) +
      " · spent " +
      b.spent +
      " · left " +
      b.left,
    source,
    observedAt: ctx.now,
  }));
  if (plan.budgets.length) {
    r.summary = {
      label: r.observation,
      values: [...plan.budgets]
        .sort((a, b) => Number(b.over) - Number(a.over))
        .slice(0, 5)
        .map((b) => ({ label: b.category + " left", value: b.left })),
    };
    r.missing.push("Current month in progress. Missing imports can understate spending.");
    const current = localTools.summariseMonth(ctx.dataset, plan.budgetMonth);
    if (current.unresolvedDuplicates)
      r.missing.push("Unresolved duplicates can overstate spending.");
  }
  return r;
}

export function answer(
  question: string,
  ctx: FinanceContext,
  previous?: Reply,
  vaultDates?: readonly string[],
): Reply {
  let q = casual(question);
  if (
    /\b(?:advice|recommend\w*|pick|suggest\w*|what should i invest|which fund|which stock|buy|sell|trade)\b/i.test(
      q,
    )
  )
    return reject(
      ctx,
      "This beta provides records and projections only. It cannot recommend investments.",
    );
  if (
    !q ||
    question.length > 240 ||
    unsafePrompt(question) ||
    unsafePrompt(q) ||
    /\b(?:buy|purchase)\b.*\b(?:stocks?|shares?|funds?|crypto)\b/.test(q)
  )
    return reject(ctx);
  const mixed = [
    /\b(?:insurance|policies|coverage|premiums?)\b/,
    /\b(?:net ?worth|wealth)\b/,
    /\b(?:portfolio|holdings|investments?)\b/,
    /\b(?:bills?|payments?)\b/,
    /\b(?:income|payroll|earnings|spent|expenses?|cash ?flow|spending)\b/,
    /\b(?:goals?|targets?)\b/,
  ].filter((pattern) => pattern.test(q)).length;
  if (
    (mixed > 1 && /\b(?:or|and|vs)\b/.test(q)) ||
    (/\b(?:last|previous|prior) month\b/.test(q) &&
      /\bthis month\b/.test(q) &&
      !q.includes("compare"))
  )
    return reject(ctx, "Which topic and month should I check first?");
  q = q
    .replace(/^how rich am i[?.]?$/, "net worth")
    .replace(/^money in (?:vs|and) money out\b/, "cash flow")
    .replace(/^(?:how much |what )?(?:went out|where did my money go)\b/, "spending")
    .replace(/^(?:what |how much )?came in\b/, "income")
    .replace(/^same for /, "what about ")
    .replace(/^(?:what'?s left to spend|am i (?:ok|okay) to spend)\b/, "can i spend");
  if (previous?.topic === "purchase") q = q.replace(/^and if it'?s /, "what about ");
  if (/^(?:and )?(?:the )?month before (?:that|it)[?.]?$/.test(q)) {
    if (!previous?.period || !["income", "expenses", "cashflow"].includes(previous.topic))
      return reject(ctx, "Which month and which total should I check?");
    q = "what about " + addMonths(previous.period, -1);
  }
  if (asksForVault(q)) {
    const r = base(ctx, "documents");
    r.observation =
      vaultDates === undefined
        ? "Vault metadata unavailable."
        : vaultDates.length === 1
          ? "1 saved document."
          : vaultDates.length + " saved documents.";
    r.assumptions =
      "Only the Documents vault is counted. Originals in Imports and policy attachments are separate. No file contents were read.";
    r.suggestion = "Review the files in Documents.";
    if (!vaultDates) r.missing = ["Vault metadata"];
    else
      r.evidence = vaultDates.map((date, i) => ({
        fact: "Document " + (i + 1) + " · saved " + formatDate(istDate(date)),
        source: "Encrypted document vault · upload date",
        observedAt: date,
      }));
    return r;
  }
  if (/\bbudgets?\b/.test(q)) {
    if (
      ctx.dataset.plan &&
      /^(?:(?:show(?: me)?|review|how are|check|what are) )?(?:my )?(?:category |monthly )?budgets?(?: this month| doing| progress)?[?.]?$/.test(
        q,
      )
    )
      return budgetStatus(ctx, ctx.dataset.plan);
    return reject(
      ctx,
      "Ask ‘My budgets’ for current category limits. Changes require a separate review.",
    );
  }
  const sip = sipScenario(q, ctx, previous);
  if (sip) return sip;
  if (
    ctx.dataset.datasetId === "personal" &&
    /^(?:(?:show(?: me)?|what about|list|what are|how much (?:did i (?:invest|pay)|have i (?:invested|paid))(?: in| through| via)?) )?(?:my )?(?:recorded |total )?sips?(?: contributions| payments| history| instalments)?[?.]?$/.test(
      q,
    )
  )
    return recordedSips(ctx);
  if (/\bsip\b/.test(q) && /\d/.test(q))
    return reject(
      ctx,
      "Try ‘SIP ₹5000 monthly for 10 years at 8%’ with whole rupees, years and rate.",
    );
  if (ctx.dataset.plan) {
    if (
      /\b(insurance|polic(?:y|ies)|coverage|renewals?|nominees?|premiums?|claims?|exclusions?|protection)\b/.test(
        q,
      ) ||
      (previous?.topic === "protection" && /\b(gaps?|risks?|due)\b/.test(q))
    )
      return review(ctx, ctx.dataset.plan, true);
    if (
      /\b(retire(?:ment)?|emergency fund|debt|loan|payoff|savings rate|financial (?:plan|risks?)|sip scenario)\b/.test(
        q,
      ) ||
      (previous?.topic === "planning" && /\b(gaps?|risks?|monthly payment)\b/.test(q))
    )
      return review(ctx, ctx.dataset.plan, false);
  }
  const current = monthOf(istDate(ctx.now));
  // Resolve named months against the fixed workspace clock.
  const months = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
  ];
  q = q.replace(
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+(\d{4}))?\b/g,
    (_, name: string, year: string | undefined) => {
      const mm = String(months.indexOf(name) + 1).padStart(2, "0");
      return (
        (year ?? String(Number(current.slice(0, 4)) - (mm > current.slice(5) ? 1 : 0))) + "-" + mm
      );
    },
  );
  const explicit = q.match(/\b\d{4}-\d{2}\b/g);
  const compare = /\b(compare|comparison|changed?|difference|trend)\b/.test(q);
  const follow =
    compare ||
    /^(?:and |how about|what about|what if|instead|last month|this month|previous month)/.test(q);
  const past = /\b(last|previous|prior) month\b/.test(q);
  const time = past || q.includes("this month") || !!explicit;
  const spending =
    (compare && previous?.topic === "expenses" && !/income/.test(q)) ||
    /\b(expenses?|spent|spending|expenditure|spend)\b/.test(q);
  const income = /\b(income|earned|earnings|payroll|paycheck|make|made|earn)\b/.test(q);
  const flow = /\b(cash ?flow|monthly report|month(?:ly)? summary)\b/.test(q);
  const purchase = /\b(afford|affordability|buy|purchase|cost)\b/.test(q);
  const prev = previous?.topic;
  const priorMonthly = prev === "expenses" || prev === "cashflow" || prev === "income";
  const detail =
    /^(?:(?:which|what|show(?: me)?|list) )?(?:(?:my|the|largest|biggest|top|posted|income|expense|spending|cash flow) ){0,4}(?:transactions?|entries|postings?|charges?|rows?)(?: made up (?:this|that|the) total|(?: (?:in|for))? (?:\d{4}-\d{2}|(?:this|last|previous) month))?[?.]?$/.test(
      q,
    ) &&
    (priorMonthly || flow || spending || /\b(?:income|transactions?|charges?)\b/.test(q));
  const monthlyTopic =
    detail && !flow && !spending && (!income || /\bmade up\b/.test(q))
      ? priorMonthly
        ? prev
        : "cashflow"
      : flow || (income && spending)
        ? "cashflow"
        : income
          ? "income"
          : spending && !purchase && !/\b(can|could|available|safe|room)\b/.test(q)
            ? "expenses"
            : follow && time
              ? prev
              : undefined;
  let r: Reply;
  if (
    !purchase &&
    (monthlyTopic === "income" || monthlyTopic === "cashflow" || monthlyTopic === "expenses")
  ) {
    const period =
      explicit?.[0] ??
      (compare && previous?.period && /with (the )?(previous|prior) month/.test(q)
        ? previous.period
        : past
          ? addMonths(current, -1)
          : (follow || (detail && priorMonthly)) && !time && previous?.period
            ? previous.period
            : current);
    if (
      !isMonth(period) ||
      period > current ||
      (explicit?.length && explicit.length > 1) ||
      /\d/.test(q.replace(period, "")) ||
      /\b(week|year|yesterday|today|january|february|march|april|may|june|july|august|september|october|november|december)\b/.test(
        q,
      )
    )
      return reject(ctx, "Choose one month, for example 2026-11 or last month.");
    r = monthly(ctx, period, monthlyTopic, detail);
    if (compare && monthlyTopic === "expenses") {
      const before = addMonths(period, -1);
      const prior = monthly(ctx, before, "expenses");
      const a = localTools.summariseMonth(ctx.dataset, period);
      const b = localTools.summariseMonth(ctx.dataset, before);
      if (!a.byCategory.length || !b.byCategory.length) {
        r.missing.push("Both months need posted spending or refund records to compare.");
      } else {
        r.observation +=
          " Compared with " +
          b.label +
          " (" +
          fmt(b.netExpenses) +
          "), the recorded spending difference is " +
          fmt(a.netExpenses.subtract(b.netExpenses)) +
          ".";
        r.evidence.push(
          {
            fact: b.label + " · " + fmt(b.netExpenses),
            source: "Previous month after refunds",
            observedAt: ctx.now,
          },
          ...prior.evidence,
        );
        r.missing.push(...prior.missing);
        if (period === current)
          r.missing.push("A partial month and a full month are not directly comparable.");
      }
    }
  } else if (time) return reject(ctx);
  else if (/\b(net ?worth|wealth|assets?|liabilities)\b/.test(q)) r = position(ctx, false);
  else if (
    /\b(investments?|portfolio|holdings|brokerCsv|funds?|equity|xirr|concentration|diversif\w*|etfs?|staff_shares|dividends?|allocation|allotments?|ipo|fifo|realised|unrealised)\b/.test(
      q,
    ) ||
    (prev === "investments" &&
      /\b(risk|performance|scenario|returns?|gains?|losses|falls?|rises?|drops?|concentrated)\b/.test(
        q,
      ))
  ) {
    const shock = q.match(/\b([1-9]\d?|100)\s*(?:%|percent\b)/);
    if (/\d/.test(q.replace(shock?.[0] ?? "", "")) || (/%|percent\b/.test(q) && !shock))
      return reject(ctx, "Use one whole percentage from 1 to 100 for an investment scenario.");
    r = position(ctx, true, shock ? BigInt(shock[1]!) : 10n);
  } else if (/\b(goals?|targets?)\b/.test(q)) r = goals(ctx);
  else r = respond(q, ctx, prev);
  if (r.topic === "clarify") return reject(ctx, r.suggestion);
  if (ctx.dataset.datasetId === "personal") {
    if (
      (r.topic === "purchase" || r.topic === "availability") &&
      (!ctx.dataset.plan?.cash.review || computeAvailableToSpend(ctx).status !== "complete")
    ) {
      return {
        ...base(ctx, r.topic),
        observation: "Spending room is unknown.",
        missing: ctx.dataset.plan?.register.some((r) => r.overlap)
          ? ["Review possible duplicate accounts in Accounts."]
          : ["Confirmed cash balance, reserve and next payday"],
        suggestion: "Review balances and commitments first.",
      };
    }
    if (
      r.period &&
      !ctx.dataset.transactions.some(
        (t) => t.postedDate.startsWith(r.period!) && t.status === "posted",
      )
    ) {
      return {
        ...base(ctx, r.topic),
        period: r.period,
        observation: "No posted records for this month.",
        missing: ["Monthly activity"],
        suggestion: "Review the date or add a transaction.",
      };
    }
  }
  const warnings = ctx.dataset.sources
    .filter((s) => s.id.startsWith("statement/") && s.note)
    .map((s) => s.name + " · " + s.note);
  if (r.period)
    for (const s of ctx.dataset.sources)
      if (
        s.id.startsWith("statement/") &&
        s.lastSyncedAt &&
        monthOf(istDate(s.lastSyncedAt)) < r.period
      )
        warnings.push(s.name + " ends before this period.");
  if (r.period)
    warnings.push(
      ...localTools
        .dataQuality(ctx)
        .sources.filter((s) => s.state !== "fresh")
        .map((s) => s.name + " · " + (s.state === "never" ? "no refresh date" : s.state)),
    );
  r.missing = [...new Set([...r.missing, ...warnings])];
  return r;
}
