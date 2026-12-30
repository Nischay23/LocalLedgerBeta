"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatDate, formatInstantIST, istDate } from "@/lib/dates";
import type { Draft, Proposal } from "@/modules/jarvis/action-contracts";
import type { Plan } from "@/modules/planning/plan";

const options = {
  expense: "Add expense",
  category: "Categorize an entry",
  budget: "Set monthly limit",
  goal: "Create goal",
  reminder: "Add reminder",
  undo: "Undo latest change",
} as const;
type Kind = keyof typeof options;
type Review = Proposal & { revision: number; draft: Draft };
type Props = {
  plan: Plan;
  busy: boolean;
  run: (input: { op: string; [key: string]: unknown }) => Promise<unknown>;
  pending: (value: boolean) => void;
};
const input = "block w-full rounded-md border border-line bg-canvas px-1";
export function ActionReview({ plan, busy, run, pending }: Props) {
  const [kind, choose] = useState<Kind>("expense");
  const [review, setReview] = useState<Review | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!review) return;
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest("section")?.scrollIntoView({ block: "center", behavior: "instant" });
  }, [review]);
  const [message, say] = useState("");
  const today = istDate(new Date().toISOString());
  const rows = plan.journal.filter((r) => !r.supersededBy);
  const stale = review && review.revision !== plan.revision;
  const label = (name: string, title: string) => (
    <label>
      {title}
      <input
        name={name}
        className={input}
        required
        maxLength={50}
        pattern={"[\\p{L}\\p{M} .&'\\x2d]+"}
      />
    </label>
  );
  const money = (name: string, title: string, zero = false) => (
    <label>
      {title}
      <input
        type="number"
        className={input}
        required
        name={name}
        min={zero ? 0 : 1}
        step={1}
        max={999999999}
        defaultValue={zero ? 0 : undefined}
      />
    </label>
  );
  const due = (
    <label>
      Due date
      <input type="date" className={input} name="due" required min={today} />
    </label>
  );
  async function preview(draft: Draft) {
    say("");
    const revision = plan.revision;
    const view = (await run({ op: "assistant", revision, draft })) as Proposal | undefined;
    if (!view?.proof) {
      say("No preview. Check values, duplicates and newer edits before trying again.");
      return;
    }
    setReview({ ...view, revision, draft });
    pending(true);
  }
  function cancel() {
    setReview(null);
    pending(false);
  }
  return (
    <div className="agent-actions">
      {review ? (
        <section className="budget-review" aria-label="Review Assistant change">
          <h3 ref={heading} tabIndex={-1} className="font-semibold">
            {options[review.draft.type]}
          </h3>
          <dl>
            <dt>Before</dt>
            <dd>{review.before}</dd>
            <dt>After</dt>
            <dd>{review.after}</dd>
          </dl>
          <small>
            {stale
              ? "Records changed. Cancel and review again."
              : "Review valid for two minutes. Saves a local record only."}
          </small>
          <div className="flex flex-wrap gap-1">
            <Button
              disabled={busy || !!stale}
              type="button"
              onClick={async () => {
                const { draft, revision, until, proof } = review;
                cancel();
                const ok = await run({
                  op: "assistant",
                  draft,
                  revision,
                  approval: { until, proof, confirmed: true },
                });
                say(ok ? "Change saved." : "Refresh to check the action log before trying again.");
              }}
            >
              Approve change
            </Button>
            <Button disabled={busy} type="button" variant="ghost" onClick={cancel}>
              Cancel review
            </Button>
          </div>
        </section>
      ) : (
        <>
          <form
            className="action-form"
            key={kind + "-" + plan.revision}
            onSubmit={(e) => {
              e.preventDefault();
              if (busy) return;
              const form = new FormData(e.currentTarget);
              const value = (key: string) => String(form.get(key) ?? "").trim();
              const category = value("category");
              switch (kind) {
                case "expense":
                  void preview({
                    type: kind,
                    kind: "expense",
                    description: value("description"),
                    category,
                    date: value("date"),
                    amount: value("amount"),
                  });
                  break;
                case "category":
                  void preview({ type: kind, id: value("id"), category });
                  break;
                case "budget":
                  void preview({ type: kind, category, limit: Number(value("limit")) });
                  break;
                case "reminder":
                  void preview({ type: kind, label: value("label"), due: value("due") });
                  break;
                case "goal":
                  void preview({
                    type: kind,
                    goal: {
                      ...(value("name") ? { name: value("name") } : {}),
                      category: category as Extract<Draft, { type: "goal" }>["goal"]["category"],
                      target: Number(value("target")),
                      allocated: Number(value("allocated")),
                      monthly: Number(value("monthly")),
                      due: value("due"),
                    },
                  });
                  break;
              }
            }}
          >
            <label>
              Prepare a change
              <select
                className={input}
                value={kind}
                disabled={busy}
                onChange={(e) => {
                  choose(e.target.value as Kind);
                  say("");
                }}
              >
                {Object.entries(options)
                  .filter(([k]) => k !== "undo")
                  .map(([k, name]) => (
                    <option key={k} value={k}>
                      {name}
                    </option>
                  ))}
              </select>
            </label>
            {kind === "expense" && (
              <>
                {label("description", "Expense description")}
                <label>
                  Expense date
                  <input
                    className={input}
                    type="date"
                    name="date"
                    required
                    defaultValue={today}
                    max={today}
                  />
                </label>
                <label>
                  Amount (₹)
                  <input
                    className={input}
                    name="amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    max="99999999.99"
                    required
                  />
                </label>
              </>
            )}
            {kind === "category" &&
              (rows.length ? (
                <label>
                  Manual entry
                  <select className={input} required name="id">
                    <option value="">Choose entry</option>
                    {rows.map((r) => (
                      <option key={r.id} value={r.id}>
                        {formatDate(r.date)} · {r.description} · ₹{r.amount}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p>No active manual or message entries to categorize.</p>
              ))}
            {["category", "expense", "budget"].includes(kind) && label("category", "Category")}
            {kind === "budget" && money("limit", "Limit (₹)")}
            {kind === "goal" && (
              <>
                <label>
                  Goal name · optional
                  <input
                    name="name"
                    className={input}
                    maxLength={40}
                    pattern="\p{L}[\p{L}\p{M} ’'\-]*"
                    title="Use letters, spaces, apostrophes or hyphens"
                  />
                </label>
                <label>
                  New goal
                  <select name="category" className={input} required>
                    <option value="">Choose category</option>
                    {["emergency", "purchase", "family", "travel", "home", "retirement"]
                      .filter((c) => !plan.targets.some((g) => g.category === c))
                      .map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                  </select>
                </label>
                {money("target", "Target (₹)")}
                {money("allocated", "Saved (₹)", true)}
                {money("monthly", "Monthly saving (₹)", true)}
                {due}
              </>
            )}
            {kind === "reminder" && (
              <>
                {label("label", "Reminder label")}
                {due}
                <small>Shown here only. No device notification or payment.</small>
              </>
            )}
            <Button type="submit" disabled={busy || (kind === "category" && !rows.length)}>
              Preview change
            </Button>
          </form>
          <div className="flex flex-wrap gap-2 text-primary">
            <Link href="/imports">Review statement</Link>
            <Link href="/portfolio">Holdings CSV</Link>
            <Link href="/plan">What if…</Link>
          </div>
          {plan.undoId && (
            <Button
              disabled={busy}
              variant="secondary"
              onClick={() => void preview({ type: "undo", id: plan.undoId! })}
            >
              Review undo
            </Button>
          )}
        </>
      )}
      <p role="status">{message}</p>
      {plan.reminders.length > 0 && (
        <section>
          <h3>Reminders</h3>
          {plan.reminders.map((r) => (
            <p key={r.id}>
              {formatDate(r.due)} · {r.label}
            </p>
          ))}
        </section>
      )}
      <details>
        <summary>Recent actions ({plan.actionLog.length})</summary>
        <p>Latest 100 changes made here. Only the last one can be undone, before another edit.</p>
        {[...plan.actionLog].reverse().map((a) => (
          <p key={a.id}>
            {options[a.kind]} · {formatInstantIST(a.at)}
          </p>
        ))}
      </details>
    </div>
  );
}
