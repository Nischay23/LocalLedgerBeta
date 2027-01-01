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

function GoalTimeline({
  plan,
  category,
  select,
  busy,
}: {
  plan: Plan;
  category: (typeof goalTypes)[number];
  select: (category: (typeof goalTypes)[number]) => void;
  busy: boolean;
}) {
  const due = plan.targets
    .map((t) => ({ t, goal: plan.goals.find((g) => g.id === "personal/" + t.category) }))
    .sort((a, b) => (a.goal?.due ?? "9999").localeCompare(b.goal?.due ?? "9999"));
  const allocated = plan.targets.reduce((n, t) => n + t.allocated, 0);
  const total = plan.targets.reduce((n, t) => n + t.target, 0);
  return (
    <section className="goal-path" aria-label="Goal deadlines">
      <div className="goal-path-total">
        <p>
          Saved across {due.length} {due.length === 1 ? "goal" : "goals"}
        </p>
        <strong>{rupees(allocated)}</strong>
        <span>of {rupees(total)}</span>
        {total > 0 && (
          <div className="path-meter" aria-hidden="true">
            <i style={{ width: Math.min(100, (allocated * 100) / total) + "%" }} />
          </div>
        )}
      </div>
      <div className="goal-horizon">
        <svg
          className="horizon-lines"
          viewBox="0 0 760 220"
          preserveAspectRatio="none"
          fill="none"
          aria-hidden="true"
        >
          {[
            "M-20 232Q68 168 154 161T349 117Q406 89 489 120C543 139 661 47 745 84L780 85",
            "M-20 220 C92 209 129 166 214 178 S360 158 430 152Q545 141 609 129T780 134",
            "M-20 220 Q168 192 260 214Q339 222 428 184 C535 147 579 211 780 156",
          ].map((line) => (
            <g key={line}>
              <path d={line + "V245H-20Z"} fill="currentColor" opacity=".055" />
              {Array.from({ length: 13 }, (_, k) => (
                <path
                  key={k}
                  d={line}
                  stroke="currentColor"
                  strokeWidth={k ? 0.8 : 1.5}
                  opacity={k ? 0.36 - k * 0.024 : 0.62}
                  transform={"translate(0 " + k * 5 + ")"}
                />
              ))}
            </g>
          ))}
        </svg>
        <div className="milestones" role="group" aria-label="Saved goals">
          {due.map(({ t, goal }, i) => {
            const title = t.name ?? t.category[0]!.toUpperCase() + t.category.slice(1);
            const Icon = icons[t.category];
            return (
              <div
                key={t.category}
                className="milestone"
                data-active={t.category === category}
                style={
                  {
                    "--rise": due.length === 1 ? 0.5 : 1 - i / (due.length - 1),
                  } as React.CSSProperties
                }
              >
                <button
                  type="button"
                  aria-describedby={"deadline-" + t.category}
                  aria-pressed={t.category === category}
                  disabled={busy}
                  onClick={() => select(t.category)}
                >
                  <Icon size={18} aria-hidden />
                  <span>{title}</span>
                </button>
                <time id={"deadline-" + t.category} dateTime={goal?.due ?? undefined}>
                  {goal?.due ? date.format(new Date(goal.due)) : "No deadline"}
                </time>
              </div>
            );
          })}
        </div>
      </div>
    </section>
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
  const [editing, setEditing] = useState(!plan.targets.length);
  const selected = plan.targets.find((g) => g.category === category);
  const goal = plan.goals.find((g) => g.id === "personal/" + category);
  const name = selected?.name ?? category[0]!.toUpperCase() + category.slice(1);
  const save = (change: object) => run({ op: "planning", revision: plan.revision, change });
  return (
    <div className="goal-board">
      {plan.targets.length > 0 && (
        <>
          <GoalTimeline
            plan={plan}
            category={category}
            select={(key) => {
              if (category !== key) setEditing(false);
              setCategory(key);
            }}
            busy={busy}
          />
          <div className="goal-switch">
            {selected && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(!editing)}
                aria-expanded={editing}
                aria-controls="goal-editor"
              >
                {editing ? "Close editor" : "Edit goal"}
              </button>
            )}
            {plan.targets.length < goalTypes.length && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setEditing(true);
                  setCategory(goalTypes.find((c) => !plan.targets.some((t) => t.category === c))!);
                }}
              >
                + New goal
              </button>
            )}
          </div>
        </>
      )}
      <div className="goal-layout" data-editing={editing || !selected}>
        <section className="goal-focus" aria-label="Savings progress" aria-live="polite">
          <div className="goal-heading">
            <h2>{name}</h2>
            {goal && (
              <span data-status={goal.status}>
                {(goal.status === "achieved" || goal.status === "on_track") && (
                  <CircleCheck size={15} aria-hidden />
                )}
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
          id="goal-editor"
          hidden={!!selected && !editing}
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
