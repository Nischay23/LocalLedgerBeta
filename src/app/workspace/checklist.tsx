import Link from "next/link";
import { formatInstantIST } from "@/lib/dates";
import type { Plan } from "@/modules/planning/plan";

export function Checklist({ plan }: { plan: Plan }) {
  return (
    <details
      className="entry-form"
      open={!plan.cash.review && !plan.register.length && !plan.brokers.length}
    >
      <summary className="cursor-pointer font-semibold">First workspace checklist</summary>
      <p className="mt-1">
        Use account nicknames. Never enter account numbers or banking credentials.
      </p>
      <ol className="my-2 space-y-1">
        <li>
          <Link href="/accounts" className="text-primary underline">
            1. Review accounts and cash
          </Link>{" "}
          ·{" "}
          {plan.cash.review
            ? "Confirmed " + formatInstantIST(plan.cash.review.confirmedAt)
            : "Required for spending estimates"}{" "}
          — balances, reserve and next payday.
        </li>
        <li>
          2. Include any{" "}
          <Link href="/accounts#card" className="text-primary underline">
            card debt
          </Link>{" "}
          and{" "}
          <Link href="/protection" className="text-primary underline">
            premiums
          </Link>{" "}
          before relying on estimates.
        </li>
        <li>
          3. Optional ·{" "}
          <Link href="/imports" className="text-primary underline">
            Reconcile statements
          </Link>
          ,{" "}
          <Link href="/portfolio" className="text-primary underline">
            value investments
          </Link>{" "}
          or{" "}
          <Link href="/goals" className="text-primary underline">
            set savings goals
          </Link>
          .
        </li>
      </ol>
      <p className="text-caption text-muted">
        Live connections and automatic prices are unavailable. Missing accounts can make totals
        incomplete.
      </p>
    </details>
  );
}
