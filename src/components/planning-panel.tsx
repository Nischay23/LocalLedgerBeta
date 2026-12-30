"use client";
import { useState, useRef } from "react";
import Link from "next/link";
import { formatDate, istDate, monthLabel } from "@/lib/dates";
import { ShieldCheck, ChartSpline, Target } from "lucide-react";
import { Button } from "./ui/button";
import { ButtonLink } from "./ui/button-link";
import { calculate, cash, projectionLabel, rupees } from "@/modules/planning/calculators";
import type { Plan } from "@/modules/planning/plan";
import {
  budgetKey,
  types,
  example,
  type PolicyId,
  extract,
  type Settings,
  type Policy,
  type Change,
} from "@/modules/planning/contracts";
import { formatBasisPoints } from "@/modules/finance/goals";

type Run = (body: { op: string; [key: string]: unknown }) => Promise<unknown>;
type Props = { plan: Plan; busy?: boolean; run?: Run };
const card = "glass-panel wide min-w-0 space-y-2 rounded-lg p-2 sm:p-3";
const tile = "min-w-0 space-y-1 rounded-lg border border-line bg-sunken p-2";
const muted = "text-caption text-muted";
const field = "min-h-[44px] min-w-0 max-w-full rounded-md border border-line bg-canvas px-1";
const inr = (x: number) => cash(rupees(x));
const controls: [keyof Settings, string, number, number, number][] = [
  ["expenses", "Monthly needs (₹)", 1000, 500000, 1000],
  ["months", "Reserve months", 1, 18, 1],
  ["extra", "Extra monthly repayment (₹)", 0, 100000, 500],
  ["loanRate", "Loan APR (%)", 0, 30, 1],
  ["sip", "Monthly retirement SIP (₹)", 0, 200000, 500],
  ["years", "Years until retirement", 1, 40, 1],
  ["returnRate", "Nominal return (%)", 0, 15, 1],
  ["inflation", "Annual inflation (%)", 0, 10, 1],
  ["retirementYears", "Years in retirement", 1, 40, 1],
  ["lifeTarget", "Life cover target (₹)", 0, 50000000, 100000],
  ["healthTarget", "Health cover target (₹)", 0, 10000000, 50000],
];

function Budgets({ plan, busy, run }: Props) {
  const [category, setCategory] = useState("");
  const [limit, setLimit] = useState("");
  const [proposal, review] = useState<{
    category: string;
    before: number | null;
    after: number | null;
    revision: number;
  } | null>(null);
  const [message, say] = useState("");
  const [undo, setUndo] = useState<typeof proposal>(null);
  const current = plan.budgets.find((item) => budgetKey(item.category) === budgetKey(category));
  function edit(name: string, amount: string) {
    setCategory(name);
    setLimit(amount);
    review(null);
    say("");
  }
  const label = (n: number | null) => (n === null ? "No limit" : inr(n));
  return (
    <section className="category-budgets" aria-labelledby="budget-header">
      <h3 id="budget-header">Category budgets · {monthLabel(plan.budgetMonth)}</h3>
      <p className={muted}>
        Monthly limits repeat. Spent is recorded spending after refunds. Transfers and card payments
        are excluded. Gaps in your records can overstate what’s left.
      </p>
      {!plan.budgets.length && <p>No limits set yet. Start with a category from Transactions.</p>}
      {plan.budgets.map((item) => (
        <div className="budget-row" key={item.category}>
          <strong>{item.category}</strong>
          <span>
            <small>Limit</small>
            {inr(item.limit)}
          </span>
          <span>
            <small>Spent</small>
            {item.spent}
          </span>
          <span data-risk={item.over}>
            <small>{item.over ? "Over budget" : "Left"}</small>
            {item.over ? item.left.replace("-", "") : item.left}
          </span>
          {run && (
            <Button
              disabled={busy}
              variant="secondary"
              onClick={() => edit(item.category, String(item.limit))}
            >
              Edit {item.category} budget
            </Button>
          )}
        </div>
      ))}
      {run && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const name = category.trim();
              if (
                !/^[\p{L}\p{M} .&'-]{1,50}$/u.test(name) ||
                !Number.isSafeInteger(Number(limit)) ||
                Number(limit) < 1
              ) {
                say("Check the category and enter a positive whole amount.");
                return;
              }
              if (current?.limit === Number(limit)) {
                say("This limit is already saved.");
                return;
              }
              review({
                category: current?.category ?? name,
                before: current?.limit ?? null,
                after: Number(limit),
                revision: plan.revision,
              });
              say("");
            }}
          >
            <label>
              Budget category
              <input
                className={field}
                maxLength={50}
                list="budget-categories"
                required
                value={category}
                onChange={(e) => edit(e.target.value, limit)}
              />
            </label>
            <datalist id="budget-categories">
              {plan.budgetOptions.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <label>
              Monthly limit (₹)
              <input
                className={field}
                type="number"
                min={1}
                max={999999999}
                step={1}
                required
                value={limit}
                onChange={(e) => edit(category, e.target.value)}
              />
            </label>
            <Button type="submit" disabled={busy}>
              Review budget
            </Button>
            {current && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  review({
                    category: current.category,
                    before: current.limit,
                    after: null,
                    revision: plan.revision,
                  })
                }
              >
                Remove limit
              </Button>
            )}
          </form>
          {proposal && (
            <div className="budget-review">
              <p>
                {proposal.category} · {label(proposal.before)} → {label(proposal.after)}
              </p>
              <Button
                disabled={busy || proposal.revision !== plan.revision}
                onClick={async () => {
                  const ok = await run({
                    op: "planning",
                    revision: proposal.revision,
                    change: { type: "budget", category: proposal.category, limit: proposal.after },
                  });
                  if (!ok) {
                    say("Budget not saved. Refresh and review the latest limits.");
                    return;
                  }
                  setUndo({
                    category: proposal.category,
                    before: proposal.after,
                    after: proposal.before,
                    revision: proposal.revision + 1,
                  });
                  edit("", "");
                  say("Budget updated.");
                }}
              >
                Confirm budget
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => review(null)}>
                Cancel
              </Button>
              {proposal.revision !== plan.revision && (
                <p role="alert">Your plan has changed. Review the budget again.</p>
              )}
            </div>
          )}
          {undo && !proposal && undo.revision === plan.revision && (
            <Button variant="ghost" onClick={() => review(undo)}>
              Undo budget change
            </Button>
          )}
          <p role="status">{message}</p>
        </>
      )}
    </section>
  );
}
function nextStep(note: string) {
  if (/loan|emi/i.test(note)) return ["/accounts#loan", "Review loans"];
  if (/allocation|fresh review/i.test(note)) return ["/goals", "Review goals"];
  if (/income/i.test(note)) return ["/transactions", "Review income"];
  return ["/imports", "Review statements"];
}

export function Planner({ plan: p, busy, run }: Props) {
  const [s, set] = useState(p.settings);
  const [drafts, setDrafts] = useState<Partial<Record<keyof Settings, string>>>({});
  const assumptions = useRef<HTMLHeadingElement>(null);
  const [year, pick] = useState<number | null>(null);
  const [message, notify] = useState("");
  const invalid = ([key, , min, max]: (typeof controls)[number]) => {
    const text = drafts[key];
    return text !== undefined && (!/^\d+$/.test(text) || Number(text) < min || Number(text) > max);
  };
  function renderControl(control: (typeof controls)[number]) {
    const [key, label, min, max] = control;
    function update(text: string) {
      setDrafts((d) => ({ ...d, [key]: text }));
      if (/^\d+$/.test(text) && Number(text) >= min && Number(text) <= max) {
        set((prev) => ({ ...prev, [key]: Number(text) }));
        pick(null);
      }
      notify("");
    }
    return (
      <div key={key} className="assumption">
        <label htmlFor={"range-" + key}>{label}</label>
        <input
          type="number"
          className={field}
          aria-label={"Exact " + label}
          aria-invalid={invalid(control)}
          min={min}
          max={max}
          step="1"
          value={drafts[key] ?? s[key]}
          onChange={(e) => update(e.target.value)}
        />
        <input
          id={"range-" + key}
          className="accent-primary"
          type="range"
          min={min}
          max={max}
          step={1}
          value={s[key]}
          onChange={(e) => update(e.target.value)}
        />
        {invalid(control) && (
          <p role="alert">
            Use a whole number from {min} to {max}. Projection uses the last valid value.
          </p>
        )}
      </div>
    );
  }
  const v = calculate(s, p.inputs);
  const point = v.series[Math.min(year ?? s.years, s.years) - 1]!;
  const divisor = BigInt(v.series.at(-1)!.minor) || 1n;
  const changed = controls.some(([k]) => p.settings[k] !== s[k]);
  return (
    <section id="planning" className={card}>
      <h2 className="flex items-center gap-1 text-title">
        <ChartSpline aria-hidden /> Financial plan
      </h2>
      <p className={muted}>
        Illustrative scenario · {monthLabel(p.period)} savings rate {p.savings ?? "unknown"} ·
        income {p.income} less spending {p.expenses}. Transfers and trades excluded.
      </p>
      <Budgets plan={p} {...(run ? { run } : {})} {...(busy !== undefined ? { busy } : {})} />
      <div className="grid gap-1 sm:grid-cols-2 xl:grid-cols-3">
        {[
          [
            "Reserve needed",
            v.required,
            s.months +
              " months × " +
              inr(s.expenses) +
              " · Gap " +
              (v.emergencyGap ?? "unknown") +
              " after earmarked savings",
          ],
          [
            "Loan payoff",
            v.months === null ? "Unavailable" : v.months + " months",
            v.interest
              ? "Interest " + v.interest + " · saved " + (v.saved ?? "unknown")
              : "Check principal, EMI and interest. Limit 600 months.",
          ],
          ["Retirement target", v.projected.needed, "Projected shortfall " + v.projected.shortfall],
        ].map(([label, value, note]) => (
          <div className={tile} key={label}>
            <p className={muted}>{label}</p>
            <strong className="text-lead tabular-nums [overflow-wrap:anywhere]">{value}</strong>
            <p className={muted}>{note}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-2 lg:grid-cols-2">
        <div className="min-w-0 space-y-1">
          <h3 className="font-semibold">Retirement savings trajectory</h3>
          <p className="text-lead text-primary tabular-nums" aria-live="polite">
            Year {point.year} · {projectionLabel(BigInt(point.minor))}
          </p>
          <div className="flex min-w-0 items-end gap-0.5 overflow-x-auto rounded-lg bg-sunken p-1">
            {v.series.map((a) => (
              <button
                type="button"
                aria-label={"Projection year " + a.year + " · " + projectionLabel(BigInt(a.minor))}
                aria-pressed={point.year === a.year}
                key={a.year}
                onClick={() => pick(a.year)}
                onFocus={() => pick(a.year)}
                className="flex min-w-[34px] flex-1 flex-col items-center text-caption"
              >
                <span className="flex h-[128px] w-full items-end">
                  <span
                    className={
                      "block w-full rounded-t-md motion-safe:transition-opacity " +
                      (a.year === point.year ? "bg-primary" : "bg-muted")
                    }
                    style={{ height: String((BigInt(a.minor) * 100n) / divisor) + "%" }}
                  />
                </span>
                {a.year}
              </button>
            ))}
          </div>
          <p>
            Contributions {v.projected.contributions} · projected balance {v.projected.future}
          </p>
          <p className={muted}>
            Opening retirement savings {cash(BigInt(p.inputs.retirement))}. Month-end SIP, monthly
            compounding and annual expense increases. Withdrawals start at retirement. Returns are
            illustrative. Taxes and fees excluded.
          </p>
          <p className={muted}>
            Personal loan {p.inputs.loan === null ? "unknown" : cash(BigInt(p.inputs.loan))} as of{" "}
            {p.loanDate ? formatDate(istDate(p.loanDate)) : "unknown"} · scheduled EMI{" "}
            {p.inputs.emi === null ? "unknown" : cash(BigInt(p.inputs.emi))}. Monthly interest uses
            APR divided by 12.
          </p>
        </div>
        <div className="min-w-0 space-y-1">
          <h3 ref={assumptions} tabIndex={-1} className="scroll-mt-24 font-semibold">
            Adjust assumptions
          </h3>
          <p className={muted}>
            Whole rupees and percentages. These settings do not schedule payments or move money.
          </p>
          {controls.slice(0, 6).map(renderControl)}
          <details>
            <summary className="cursor-pointer py-1 font-semibold">
              Returns, inflation and cover targets
            </summary>
            {controls.slice(6).map(renderControl)}
          </details>
          <div className="flex flex-wrap gap-1">
            {run ? (
              <Button
                disabled={busy || !changed || controls.some(invalid)}
                onClick={async () => {
                  const result = await run({
                    op: "planning",
                    revision: p.revision,
                    change: { type: "settings", settings: s },
                  });
                  notify(result ? "Plan saved." : "Plan unchanged. Refresh and retry.");
                }}
              >
                Save assumptions
              </Button>
            ) : (
              <ButtonLink href="/workspace">Open private plan</ButtonLink>
            )}
            <Button
              variant="secondary"
              disabled={(!changed && !controls.some(invalid)) || busy}
              onClick={() => {
                set(p.settings);
                setDrafts({});
                assumptions.current?.focus({ preventScroll: true });
                assumptions.current?.scrollIntoView({ block: "start", behavior: "instant" });
                pick(null);
                notify("");
              }}
            >
              Reset scenario
            </Button>
          </div>
          <p role="status">{message || (changed ? "Unsaved scenario" : "")}</p>
        </div>
      </div>
      <h3 className="flex items-center gap-1 font-semibold">
        <Target aria-hidden size={18} /> Goals at current contributions
      </h3>
      <p className={muted}>
        No assumed growth. Projected through each target month. Allocations are already part of your
        assets.
      </p>
      {p.goals.map((g) => (
        <div key={g.id} className="border-t border-line pt-1">
          <div className="flex flex-wrap justify-between gap-1">
            <strong>{g.category === "emergency" ? "Emergency savings goal" : g.name}</strong>
            <span>
              {g.allocated} of {g.target} · {formatBasisPoints(g.progress)}
            </span>
          </div>
          {g.category === "emergency" && (
            <p className={muted}>
              Your saved goal is a milestone. The reserve calculation above uses monthly needs and
              counts these same savings once.
            </p>
          )}
          <div className="my-1 h-1 rounded-full bg-sunken">
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: g.progress / 100 + "%" }}
            />
          </div>
          <p className={muted}>
            {g.status.replaceAll("_", " ")} · {g.due ? formatDate(g.due) : "Date missing"} ·
            projected {g.projectionDisplay ?? "unavailable"} · required monthly {g.monthly ?? "n/a"}
          </p>
        </div>
      ))}
      {p.warnings.map((text) => (
        <p className={muted} key={text}>
          {text}{" "}
          <Link className="text-primary underline" href={nextStep(text)[0]!}>
            {nextStep(text)[1]}
          </Link>
        </p>
      ))}
    </section>
  );
}

type Review = { policy: Policy; document: string; until: number; revision: number; proof: string };
function Terms({ policy: q }: { policy: Policy }) {
  return (
    <div className="space-y-1">
      <h3 className="text-lead font-semibold capitalize">
        {q.id} · {inr(q.cover)}
      </h3>
      <p>
        Premium {inr(q.premium)} due {formatDate(q.due)} · renewal {formatDate(q.renewal)}
      </p>
      <p className={muted}>
        Maturity {formatDate(q.maturity)} · nominee {q.nominee} · excludes {q.exclusion}
      </p>
    </div>
  );
}

export function Protection({
  plan: p,
  busy,
  run,
  personal = false,
}: Props & { personal?: boolean }) {
  const [selection, choose] = useState<PolicyId>("health");
  const sample = extract(example(selection))!;
  const [preview, show] = useState<Review | null>(null);
  const [verified, verify] = useState(false);
  const [document, setDocument] = useState("");
  const [notice, tell] = useState("");
  async function save(change: Change) {
    const result = await run?.({ op: "planning", revision: p.revision, change });
    tell(
      result
        ? "Protection records updated."
        : "No change saved. Check the details or refresh your workspace.",
    );
    if (result) {
      show(null);
      verify(false);
      setDocument("");
    }
  }
  async function review() {
    show(null);
    verify(false);
    const result = (await run?.({ op: "policyPreview", document })) as
      Omit<Review, "document"> | undefined;
    if (!result) {
      tell("Select an unused synthetic policy template.");
      return;
    }
    show({ ...result, document });
    tell("Check every field before saving.");
  }
  return (
    <section id="protection" className={card}>
      <h2 className="flex items-center gap-1 text-title">
        <ShieldCheck aria-hidden /> Protection review
      </h2>
      <p className={muted}>
        Face limits against saved scenario targets. Unknown cover requires verification. Exclusions
        and eligibility may reduce benefits.
      </p>
      <div className="grid gap-1 sm:grid-cols-2">
        {p.gaps.map((g) => (
          <div key={g.id} className={tile}>
            <h3 className="font-semibold capitalize">{g.id} cover</h3>
            <strong className="text-lead tabular-nums">
              {g.cover === null ? "Unverified" : inr(g.cover)}
            </strong>
            <p className={muted}>
              Target {inr(g.target)} · gap {g.gap === null ? "unknown" : inr(g.gap)}
            </p>
            {g.cover !== null && g.target > 0 && (
              <div className="h-1 rounded-full bg-canvas">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: Math.min(100, (100 * g.cover) / g.target) + "%" }}
                />
              </div>
            )}
          </div>
        ))}
      </div>
      <h3 className="font-semibold">Premiums to review</h3>
      {!p.premiums.length && <p className="empty-message">No unpaid premiums recorded.</p>}
      {p.premiums.map((x) => (
        <div
          key={x.name}
          className="flex flex-wrap justify-between gap-1 border-b border-line pb-1"
        >
          <span>
            {x.name} · {formatDate(x.due)}
          </span>
          <strong>{x.amount}</strong>
        </div>
      ))}
      <p className={muted}>
        Premiums due before payday reduce spending room once. Paid status records a past event. Cash
        balances stay unchanged.
      </p>
      {!p.policies.length && (
        <p className="empty-message">
          No policies verified. A scheduled premium cannot establish active coverage.
        </p>
      )}
      {p.policies.map((q) => (
        <article key={q.id} className={tile}>
          <Terms policy={q} />
          <p className="font-semibold text-primary">
            {q.expired
              ? "Expired"
              : q.days < 0
                ? "Renewal overdue"
                : "Renewal in " + q.days + " days"}{" "}
            · {q.paid ? "paid" : "unpaid"}
          </p>
          {run && (
            <div className="flex flex-wrap gap-1">
              <Button
                disabled={busy}
                variant="secondary"
                onClick={() => save({ type: "premium", id: q.id, paid: !q.paid })}
              >
                Mark {q.id} {q.paid ? "unpaid" : "paid"}
              </Button>
              <Button
                disabled={busy}
                variant="secondary"
                onClick={() => run({ op: "policyFile", id: q.id })}
              >
                Download {q.id} policy
              </Button>
              <Button
                disabled={busy}
                variant="ghost"
                onClick={() => {
                  if (window.confirm("Remove this policy, its manual schedule and claim history?"))
                    void save({ type: "remove", id: q.id });
                }}
              >
                Remove {q.id} policy
              </Button>
            </div>
          )}
          <details>
            <summary className="cursor-pointer py-1 font-semibold">
              Claims · {q.claims.length}
            </summary>
            <p className={muted}>
              Local tracking only. No insurer is contacted. Claim amounts never credit an account.
            </p>
            {q.claims.map((c, i) => (
              <div key={i} className="flex flex-wrap items-center gap-1 py-1">
                <span>
                  {inr(c.amount)} · {c.status}
                </span>
                {run &&
                  c.status === "filed" &&
                  (["settled", "declined"] as const).map((status) => (
                    <Button
                      key={status}
                      disabled={busy}
                      variant="secondary"
                      onClick={() => save({ type: "resolve", id: q.id, index: i, status })}
                    >
                      Mark {status}
                    </Button>
                  ))}
              </div>
            ))}
            {run && !q.claims.some((c) => c.status === "filed") && q.claims.length < 12 && (
              <form
                className="flex flex-wrap items-end gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  void save({
                    type: "claim",
                    id: q.id,
                    amount: Number(new FormData(e.currentTarget).get("amount")),
                  });
                }}
              >
                <label className="min-w-0">
                  Claim amount (₹)
                  <input
                    className={field + " block"}
                    name="amount"
                    type="number"
                    min={1}
                    max={q.cover}
                    required
                  />
                </label>
                <Button type="submit" disabled={busy}>
                  Track claim
                </Button>
              </form>
            )}
          </details>
        </article>
      ))}
      {personal ? null : run ? (
        <div className="space-y-1 border-t border-line pt-2">
          <h3 className="font-semibold">Verify a synthetic policy</h3>
          <>
            <p className={muted}>
              Use these sample documents only. Download a template, select it and review the
              extracted terms. Verified files are encrypted in this workspace.
            </p>
            <div className="flex flex-wrap gap-2">
              {types.map((id) => (
                <a
                  className="py-1 text-primary underline"
                  key={id}
                  download
                  href={"/policies/" + id + ".txt"}
                >
                  {id} sample
                </a>
              ))}
            </div>
          </>
          <label className="block">
            Synthetic policy (.txt, up to 2 KiB)
            <input
              className="block w-full min-w-0 py-1"
              type="file"
              accept=".txt,text/plain"
              disabled={busy}
              key={p.revision}
              onChange={async (e) => {
                const input = e.currentTarget;
                const file = input.files?.[0];
                show(null);
                setDocument("");
                verify(false);
                tell("");
                if (!file) return;
                if (!file.name.toLowerCase().endsWith(".txt") || file.size > 2048) {
                  tell("Choose a small synthetic TXT file.");
                  return;
                }
                try {
                  const text = new TextDecoder("utf-8", { fatal: true }).decode(
                    await file.arrayBuffer(),
                  );
                  if (input.files?.[0] !== file) return;
                  if (!extract(text)) throw Error();
                  setDocument(text);
                } catch {
                  tell("Use an unchanged synthetic policy template.");
                }
              }}
            />
          </label>
          <Button disabled={busy || !document} onClick={review}>
            Preview policy
          </Button>
          {preview && (
            <div className={tile}>
              <Terms policy={preview.policy} />
              <label className="block py-1">
                <input
                  type="checkbox"
                  checked={verified}
                  onChange={(e) => verify(e.target.checked)}
                />{" "}
                I verified the extracted terms against the synthetic document.
              </label>
              <Button
                disabled={!verified || busy || preview.revision !== p.revision}
                onClick={() =>
                  save({
                    type: "verify",
                    verified: true,
                    document: preview.document,
                    until: preview.until,
                    proof: preview.proof,
                  })
                }
              >
                Save verified policy
              </Button>
            </div>
          )}
          <p role="status">{notice}</p>
        </div>
      ) : (
        <div className="space-y-2">
          <h3 className="font-semibold">Explore sample policy terms</h3>
          <div className="flex flex-wrap gap-1">
            {types.map((id) => (
              <Button
                key={id}
                aria-pressed={selection === id}
                variant={selection === id ? "primary" : "secondary"}
                onClick={() => choose(id)}
              >
                {id} example
              </Button>
            ))}
          </div>
          <div className={tile} aria-live="polite">
            <Terms policy={sample} />
            <p className={muted}>Illustration only. This sample does not change your plan.</p>
          </div>
          <ButtonLink href="/workspace">Review private policies</ButtonLink>
        </div>
      )}
    </section>
  );
}
