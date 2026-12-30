import { useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  CircleCheck,
  House,
  Plane,
  ShieldCheck,
  ShoppingBag,
  Sunrise,
  Users,
} from "lucide-react";
import { Money, formatMoney } from "@/lib/money";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { goalTypes } from "@/modules/planning/contracts";
import type { Plan } from "@/modules/planning/plan";
import { formatBasisPoints } from "@/modules/finance/goals";

const icons = {
  emergency: ShieldCheck,
  purchase: ShoppingBag,
  family: Users,
  travel: Plane,
  home: House,
  retirement: Sunrise,
};
const labels = {
  on_track: "On track",
  behind: "Below pace",
  achieved: "Target reached",
  past_due: "Past due",
  no_date: "No deadline",
};
const date = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const rupees = (value: number) => formatMoney(Money.fromMinor(BigInt(value) * 100n));

function Dial({ progress, category }: { progress?: number; category: (typeof goalTypes)[number] }) {
  const Icon = icons[category];
  return (
    <div className="target-dial">
      <svg aria-hidden viewBox="0 0 200 200">
        <circle
          cx="100"
          cy="100"
          r="95"
          fill="none"
          stroke="var(--jv-fg-muted)"
          opacity=".6"
          strokeWidth="5"
          pathLength="120"
          strokeDasharray=".32 1.68"
        />
        <circle cx="100" cy="100" r="81" fill="none" stroke="var(--jv-border)" strokeWidth="11" />
        {progress !== undefined && progress > 0 && (
          <circle
            className="target-fill"
            cx="100"
            cy="100"
            r="81"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="11"
            transform="rotate(-90 100 100)"
            pathLength="10000"
            strokeDasharray="10000"
            strokeDashoffset={10000 - progress}
          />
        )}
      </svg>
      <div>
        <Icon aria-hidden size={progress === undefined ? 42 : 21} />
        {progress !== undefined && (
          <>
            <strong>{formatBasisPoints(progress)}</strong>
            <span>saved</span>
          </>
        )}
      </div>
    </div>
  );
}

export function SavingsGoals({
  plan,
  busy,
  run,
}: {
  plan: Plan;
  busy: boolean;
  run: (command: { op: string; [key: string]: unknown }) => Promise<unknown>;
}) {
  const [category, setCategory] = useState<(typeof goalTypes)[number]>(
    plan.targets[0]?.category ?? "emergency",
  );
  const selected = plan.targets.find((g) => g.category === category);
  const goal = plan.goals.find((g) => g.id === "personal/" + category);
  const name = selected?.name ?? category[0]!.toUpperCase() + category.slice(1);
  const save = (change: object) => run({ op: "planning", revision: plan.revision, change });
  return (
    <div className="goal-board">
      {plan.targets.length > 0 && (
        <div className="goal-switch" role="group" aria-label="Saved goals">
          {plan.targets.map((t) => {
            const Icon = icons[t.category];
            return (
              <button
                type="button"
                key={t.category}
                disabled={busy}
                aria-pressed={category === t.category}
                onClick={() => setCategory(t.category)}
              >
                <Icon aria-hidden size={17} />
                {t.name ?? t.category[0]!.toUpperCase() + t.category.slice(1)}
              </button>
            );
          })}
          {plan.targets.length < goalTypes.length && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setCategory(goalTypes.find((c) => !plan.targets.some((t) => t.category === c))!)
              }
            >
              + New goal
            </button>
          )}
        </div>
      )}
      <div className="goal-layout">
        <section className="goal-focus" aria-label="Savings progress" aria-live="polite">
          <div className="goal-heading">
            <h2>{name}</h2>
            {goal && (
              <span data-status={goal.status}>
                {goal.status === "achieved" && <CircleCheck size={15} aria-hidden />}
                {labels[goal.status]}
              </span>
            )}
          </div>
          <div className="goal-visual" key={category}>
            <Dial progress={goal?.progress} category={category} />
            {goal && selected ? (
              <div>
                <progress
                  className="sr-only"
                  aria-label={goal.name + " progress"}
                  max={10000}
                  value={goal.progress}
                />
                <strong>{goal.allocated}</strong>
                <p>of {goal.target}</p>
                {goal.due && (
                  <p className="goal-date">
                    <CalendarDays aria-hidden size={16} />
                    {date.format(new Date(goal.due))}
                  </p>
                )}
              </div>
            ) : (
              <div>
                <h3>What are you saving for?</h3>
                <p>Set a target and date to see how much to save each month.</p>
              </div>
            )}
          </div>
          {goal && selected ? (
            <dl className="goal-stats">
              <div>
                <dt>Left to save</dt>
                <dd>{rupees(Math.max(0, selected.target - selected.allocated))}</dd>
              </div>
              <div>
                <dt>Required monthly</dt>
                <dd>{goal.status === "achieved" ? "Complete" : (goal.monthly ?? "Unavailable")}</dd>
              </div>
              <div>
                <dt>Monthly plan</dt>
                <dd>{rupees(selected.monthly)}</dd>
              </div>
              <div>
                <dt>Projected at 0% return</dt>
                <dd>{goal.projectionDisplay ?? "Unavailable"}</dd>
              </div>
            </dl>
          ) : (
            <p className="goal-tip">
              One goal per category. Earmarked savings do not add to net worth.
            </p>
          )}
        </section>
        <form
          key={category + (selected?.reviewed ?? "")}
          className="entry-form goal-editor"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            void save({
              type: "goal",
              goal: {
                category,
                ...(String(data.get("name") ?? "").trim() ? { name: data.get("name") } : {}),
                due: data.get("due"),
                target: Number(data.get("target")),
                monthly: Number(data.get("monthly")),
                allocated: Number(data.get("allocated")),
              },
            });
          }}
        >
          <h2>{selected ? "Update savings goal" : "Set a savings goal"}</h2>
          <p className="text-caption text-muted">
            Enter whole rupees. {selected && "Earmarked savings do not add to net worth."}
          </p>
          <div className="entry-fields">
            <label>
              Goal name · optional
              <input
                name="name"
                maxLength={40}
                defaultValue={selected?.name}
                placeholder="Rainy day fund"
                pattern="\p{L}[\p{L}\p{M} ’'\-]*"
                title="Use letters, spaces, apostrophes or hyphens"
              />
            </label>
            <label>
              Goal category
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as typeof category)}
              >
                {goalTypes.map((c) => (
                  <option key={c} value={c}>
                    {c[0]!.toUpperCase() + c.slice(1)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Target (₹)
              <input
                type="number"
                required
                min="1"
                max="999999999"
                name="target"
                defaultValue={selected?.target}
              />
            </label>
            <label>
              Saved (₹)
              <input
                type="number"
                required
                min="0"
                max="999999999"
                name="allocated"
                defaultValue={selected?.allocated ?? 0}
              />
            </label>
            <label>
              Monthly saving (₹)
              <input
                type="number"
                required
                min="0"
                max="999999999"
                name="monthly"
                defaultValue={selected?.monthly ?? 0}
              />
            </label>
            <label>
              Target date
              <input type="date" required name="due" defaultValue={selected?.due} />
            </label>
          </div>
          <div className="goal-actions">
            <Button disabled={busy} type="submit">
              Save goal
            </Button>
            {selected && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Remove this savings goal?"))
                    void save({ type: "removeGoal", category });
                }}
              >
                Remove goal
              </Button>
            )}
          </div>
        </form>
      </div>
      <Link className="jv-button goal-link text-primary" href="/plan">
        Explore savings scenarios <ArrowRight aria-hidden size={17} />
      </Link>
    </div>
  );
}
