import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatDate, addDays, istDate, formatInstantIST } from "@/lib/dates";
import type { Plan } from "@/modules/planning/plan";

export function CashSettings({
  plan,
  busy,
  run,
  asOf,
}: {
  plan: Plan;
  busy: boolean;
  asOf: string;
  run: (command: { op: string; [key: string]: unknown }) => Promise<unknown>;
}) {
  const { accounts, scope, review } = plan.cash;
  const [draft, setDraft] = useState<Omit<NonNullable<typeof review>, "confirmedAt"> | null>(null);
  const [saved, setSaved] = useState(false);
  const money = {
    required: true,
    inputMode: "decimal" as const,
    pattern: "(0|[1-9][0-9]{0,8})([.][0-9]{1,2})?",
    title: "Enter rupees with up to two decimal places",
  };
  return (
    <section className="entry-form" aria-labelledby="cash-title">
      <h2 id="cash-title">Cash before payday</h2>
      <p className="text-caption text-muted">
        Use cleared balances only. Exclude credit limits and pending deposits. Enter each balance
        once. The reserve stays protected.
      </p>
      {review && (
        <p className="mt-1 text-caption">Last confirmed {formatInstantIST(review.confirmedAt)}</p>
      )}
      <form
        key={plan.revision}
        hidden={!!draft}
        onSubmit={(e) => {
          e.preventDefault();
          const values = new FormData(e.currentTarget);
          setSaved(false);
          setDraft({
            scope,
            balances: accounts.map(({ id }, i) => ({
              id,
              amount: String(values.get("balance" + i)),
            })),
            payday: String(values.get("payday")),
            reserve: String(values.get("reserve")),
          });
        }}
      >
        <div className="entry-fields">
          {accounts.map(({ id, name }, i) => (
            <label key={id}>
              {name} (₹)
              <input
                {...money}
                name={"balance" + i}
                defaultValue={review?.balances.find((b) => b.id === id)?.amount}
              />
            </label>
          ))}
          <label>
            Protected reserve (₹)
            <input {...money} name="reserve" defaultValue={review?.reserve} />
          </label>
          <label>
            Next payday
            <input
              name="payday"
              type="date"
              required
              min={addDays(istDate(asOf), 1)}
              defaultValue={review?.payday}
            />
          </label>
        </div>
        <Button type="submit" disabled={busy}>
          Review balances
        </Button>
      </form>
      {draft && (
        <div className="mt-2 space-y-1">
          <h3 className="font-semibold">Check your figures</h3>
          {draft.balances.map((b, i) => (
            <p key={b.id}>
              {accounts[i]?.name} · ₹{b.amount}
            </p>
          ))}
          <p>
            Reserve ₹{draft.reserve} · Before {formatDate(draft.payday)}
          </p>
          <p className="text-caption">
            These figures replace matching statement balances in your overview. Only recorded
            commitments are deducted. New activity requires a fresh review.
          </p>
          <div className="flex flex-wrap gap-1">
            <Button
              disabled={busy}
              onClick={async () => {
                if (
                  await run({
                    op: "planning",
                    revision: plan.revision,
                    change: { type: "cash", verified: true, review: draft },
                  })
                ) {
                  setDraft(null);
                  setSaved(true);
                }
              }}
            >
              Confirm balances and payday
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setDraft(null)}>
              Edit figures
            </Button>
          </div>
        </div>
      )}
      {saved && (
        <p role="status" className="mt-1 text-primary">
          Cash settings saved.
        </p>
      )}
    </section>
  );
}
