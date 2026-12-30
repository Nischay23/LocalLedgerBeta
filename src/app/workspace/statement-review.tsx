import { useState } from "react";
import { formatDate, isDate } from "@/lib/dates";
import type { Draft, Fields, NativeReview } from "@/modules/imports/native";
import { Button } from "@/components/ui/button";

const names: Record<keyof Fields, string> = {
  date: "Posting date",
  label: "Description",
  ref: "Reference",
  side: "Direction",
  amount: "Amount (₹)",
  balance: "Balance (₹)",
  kind: "Classification",
  related: "Original reference",
};
export function StatementReview({
  draft,
  issue,
  blocked,
  review,
  onReview,
  cancel,
}: {
  draft: Draft;
  issue: string;
  blocked: boolean;
  review: NativeReview;
  onReview: (next: NativeReview) => void;
  cancel: () => void;
}) {
  const [edits, setEdits] = useState(review.edits);
  const [checked, setChecked] = useState(false);
  const [index, setIndex] = useState(
    Math.max(
      0,
      draft.rows.findIndex((r) => r.issues.length),
    ),
  );
  const row = draft.rows[index]!;
  const pos = index + 1;
  const fields = { ...row.fields, ...edits[pos] };
  function update(name: keyof Fields, value: string) {
    setChecked(false);
    const patch = { ...edits[pos], [name]: value };
    if (name === "kind" && value !== "REFUND" && value !== "REVERSAL") patch.related = "-";
    setEdits({ ...edits, [pos]: patch });
  }
  const card = draft.source === "CARD";
  const selectClass = "min-h-[44px] w-full min-w-0 rounded-md border border-line bg-canvas px-1";
  return (
    <section className="entry-form min-w-0 space-y-2" aria-label="Check extracted fields">
      <h3 className="font-semibold">Review extraction · {review.alias}</h3>
      <p>
        {isDate(draft.start) ? formatDate(draft.start) : draft.start} –{" "}
        {isDate(draft.end) ? formatDate(draft.end) : draft.end} · Opening ₹{draft.opening} · Closing
        ₹{draft.closing}
        {card ? " debt" : ""}
      </p>
      <p className="text-caption text-muted">
        {review.statementTotals ? "Owner-supplied totals" : "Unverified layout"} · Check each line
        against the source. Classifications are suggestions. A dash means no reference.
      </p>
      {issue && <p role="alert">{issue}</p>}
      <label>
        Statement row
        <select
          className={selectClass}
          value={index}
          disabled={blocked}
          onChange={(e) => setIndex(Number(e.target.value))}
        >
          {draft.rows.map((r, i) => (
            <option key={i} value={i}>
              #{i + 1} · {r.issues.length ? "Check fields" : "Unverified"} ·{" "}
              {isDate(r.fields.date) ? formatDate(r.fields.date) : "Check date"} · {r.fields.label}
            </option>
          ))}
        </select>
      </label>
      <div className="rounded-md bg-sunken p-2 text-caption wrap-anywhere">
        <strong>
          Source · page {row.page}, line {row.line}
        </strong>
        <p>{row.original.map((c) => c || "—").join(" · ")}</p>
        <p role="status">
          {row.issues.length
            ? "Low confidence · Check " + row.issues.join(", ")
            : "Fields extracted · Verify direction and classification"}
        </p>
      </div>
      <fieldset disabled={blocked} className="entry-fields min-w-0">
        {(Object.keys(names) as (keyof Fields)[]).map((key) => {
          if (key === "balance" && card && !row.fields.balance && !row.issues.includes("balance"))
            return null;
          const options =
            key === "side"
              ? ["DR", "CR"]
              : key === "kind"
                ? [
                    "EXPENSE",
                    ...(card ? ["PAYMENT"] : ["TRANSFER", "INCOME"]),
                    "REFUND",
                    "REVERSAL",
                  ]
                : null;
          const value = fields[key];
          return (
            <label key={key} className="min-w-0">
              {names[key]}
              {options ? (
                <select
                  className={selectClass}
                  value={value}
                  onChange={(e) => update(key, e.target.value)}
                >
                  <option value="">Choose…</option>
                  {options.map((o) => (
                    <option key={o} value={o}>
                      {o === "DR" ? "Debit" : o === "CR" ? "Credit" : o}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  className={selectClass}
                  value={value}
                  type={key === "date" ? "date" : "text"}
                  autoComplete="off"
                  maxLength={key === "label" ? 96 : key === "amount" || key === "balance" ? 24 : 32}
                  inputMode={key === "amount" || key === "balance" ? "decimal" : "text"}
                  onChange={(e) => update(key, e.target.value)}
                />
              )}
            </label>
          );
        })}
      </fieldset>
      <div className="flex flex-wrap gap-1">
        <Button variant="ghost" disabled={blocked || !index} onClick={() => setIndex(index - 1)}>
          Previous row
        </Button>
        <Button
          variant="ghost"
          disabled={blocked || pos === draft.rows.length}
          onClick={() => setIndex(index + 1)}
        >
          Next row
        </Button>
      </div>
      <label>
        <input
          type="checkbox"
          disabled={blocked}
          checked={checked}
          onChange={(e) => setChecked(e.target.checked)}
        />{" "}
        I verified the account, period, amounts and classifications against this statement.
      </label>
      <div className="flex flex-wrap gap-1">
        <Button
          disabled={blocked || !checked}
          onClick={() => onReview({ ...review, edits, verified: true })}
        >
          Reconcile reviewed rows
        </Button>
        <Button variant="ghost" disabled={blocked} onClick={cancel}>
          Cancel extraction
        </Button>
      </div>
    </section>
  );
}
