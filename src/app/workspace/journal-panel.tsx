import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Plus, ArrowDownLeft, ArrowUpRight, Search } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { formatMoney, Money } from "@/lib/money";
import { formatDate, monthLabel, istDate } from "@/lib/dates";
import {
  parseAlert,
  journalLimit,
  statementMatches,
  type Journal,
} from "@/modules/finance/journal";
import type { FinanceView } from "./finance-panel";
import { useLedgerPage } from "./use-ledger-page";
import type { Registration } from "@/modules/finance/register";
import { extractMessages, possibleMatch, type Draft } from "@/modules/finance/capture";
import { exact } from "@/modules/finance/cash-review";

function paise(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return whole + "." + fraction.padEnd(2, "0");
}
type Props = {
  view: FinanceView & {
    asOf: string;
    plan: { journal: Journal; revision: number; register: Registration[] };
  };
  busy: boolean;
  run: (command: { op: string; [key: string]: unknown }) => Promise<unknown>;
};
export function JournalPanel({ view, busy, run }: Props) {
  const query = useSearchParams();
  const [open, setOpen] = useState(query.has("add"));
  const [editing, setEditing] = useState<Journal[number]>();
  const [search, setSearch] = useState("");
  const [from, start] = useState("");
  const [to, end] = useState("");
  const [category, choose] = useState("");
  const invalidRange = !!from && !!to && from > to;
  const filterCategories =
    view.ledgerWindow?.categories ??
    [...new Set(view.ledger.flatMap((r) => (r.category ? [r.category] : [])))].sort();
  const [filter, setFilter] = useState("");
  const [feedback, setFeedback] = useState("");
  const [alertError, setAlertError] = useState("");
  const editor = useRef<HTMLFormElement>(null);
  const message = useRef<HTMLTextAreaElement>(null);
  const [capture, setCapture] = useState(false);
  const journal = view.plan.journal;
  const full = journal.length >= journalLimit;
  const categories = Array.from(new Set(journal.map((r) => r.category))).sort();
  const { rows, months, count, offset, setOffset, pending, failed } = useLedgerPage(
    view,
    search,
    filter,
    20,
    invalidRange ? {} : { from, to, category },
  );
  const manualById = new Map(journal.map((t) => [t.id, t]));
  function begin(row?: Journal[number]) {
    setCapture(false);
    setEditing(row);
    setOpen(true);
    setAlertError("");
    setFeedback("");
    requestAnimationFrame(() => editor.current?.querySelector("input")?.focus());
  }
  async function save(change: object, reviewedStatements?: string[]) {
    setFeedback("");
    if (
      (await run({ op: "planning", revision: view.plan.revision, change, reviewedStatements })) ===
      true
    ) {
      setEditing(undefined);
      setOpen(false);
      setFeedback("Ledger updated.");
    }
  }
  function preview() {
    if (!message.current || !editor.current) return;
    const result = parseAlert(message.current.value);
    message.current.value = "";
    if (!result) {
      setAlertError("Use the redacted format shown. No text was retained.");
      return;
    }
    for (const [name, value] of Object.entries(result)) {
      const field = editor.current.elements.namedItem(name);
      if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement)
        field.value = value;
    }
    setAlertError("Review the amount, date and category before saving.");
  }
  return (
    <>
      <div className="ledger-actions">
        <Button disabled={busy || full} onClick={() => begin()}>
          <Plus size={16} aria-hidden /> Add transaction
        </Button>
        <Link className="jv-button px-1 text-primary" href="/imports">
          Import statement
        </Link>
        <Button
          variant="secondary"
          disabled={busy || full}
          aria-expanded={capture}
          onClick={() => {
            setOpen(false);
            setCapture(!capture);
            setFeedback("");
          }}
        >
          Review messages
        </Button>
      </div>
      <details className="ledger-capacity text-caption text-muted" open={full || undefined}>
        <summary>
          {journal.length} of {journalLimit.toLocaleString("en-IN")} manual entries
        </summary>
        <p>
          This limit keeps the encrypted journal small enough to edit and back up. Message entries
          count toward it. Statement rows are separate.
          {full ? " · At capacity. Existing entries can still be edited or deleted." : ""}
        </p>
      </details>
      {capture && <Capture view={view} busy={busy} run={run} />}
      {open && (!full || editing) && (
        <form
          ref={editor}
          key={editing?.id ?? "new"}
          className="entry-form"
          onSubmit={(event) => {
            event.preventDefault();
            const values = Object.fromEntries(new FormData(event.currentTarget));
            if (
              !editing &&
              journal.some(
                (r) =>
                  r.date === values.date &&
                  r.kind === values.kind &&
                  r.description === values.description &&
                  paise(r.amount) === paise(String(values.amount)),
              ) &&
              !window.confirm("An identical manual entry exists. Keep both?")
            )
              return;
            const matches = statementMatches(
              {
                date: String(values.date),
                kind: String(values.kind),
                amount: String(values.amount),
              },
              view.matchIndex ?? view.ledger,
            );
            if (
              matches.length &&
              !window.confirm(
                "A statement shows the same signed amount near this date. Save only if this is a separate transaction.",
              )
            )
              return;
            void save({ ...values, type: "record", id: editing?.id }, matches);
          }}
        >
          <h2>{editing ? "Edit transaction" : "New transaction"}</h2>
          <p className="text-caption text-muted">
            Manual entries affect cash flow, never account balances.
          </p>
          <div className="entry-fields">
            <label>
              Description
              <input
                name="description"
                defaultValue={editing?.description}
                required
                maxLength={50}
                pattern="[A-Za-z .&amp;'\-]+"
                placeholder="Lunch"
              />
            </label>
            <label>
              Amount (₹)
              <input
                name="amount"
                required
                inputMode="decimal"
                pattern="(0|[1-9][0-9]{0,7})(\.[0-9]{1,2})?"
                placeholder="0.00"
                defaultValue={editing?.amount}
              />
            </label>
            <label>
              Type
              <select name="kind" defaultValue={editing?.kind ?? "expense"}>
                <option value="expense">Expense</option>
                <option value="income">Income</option>
                <option value="refund">Refund</option>
              </select>
            </label>
            <label>
              Category
              <input
                required
                name="category"
                list="categories"
                defaultValue={editing?.category}
                maxLength={50}
                placeholder="Meals"
              />
            </label>
            <datalist id="categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <label>
              Date
              <input
                type="date"
                required
                name="date"
                defaultValue={editing?.date ?? istDate(view.asOf)}
                max={istDate(view.asOf)}
              />
            </label>
          </div>
          {!editing && (
            <details>
              <summary>Paste a redacted message</summary>
              <label>
                Example format · INR 25 debited at Cafe on 2026-12-01
                <textarea
                  ref={message}
                  maxLength={160}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Redacted text only. No account numbers or codes."
                />
              </label>
              <Button type="button" variant="secondary" onClick={preview}>
                Extract fields
              </Button>
              <p role="status">{alertError}</p>
            </details>
          )}
          <div className="flex gap-1">
            <Button type="submit" disabled={busy}>
              Save transaction
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setOpen(false);
                setEditing(undefined);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
      <p role="status">{feedback}</p>
      <section className="journal">
        <div className="ledger-actions">
          <label className="ledger-search">
            <Search size={18} aria-hidden />
            <input
              aria-label="Search ledger"
              maxLength={80}
              type="search"
              placeholder="Search ledger"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <select
            aria-label="Filter transaction type"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">All types</option>
            {["expense", "income", "refund", "transfer", "card_payment"].map((k) => (
              <option key={k} value={k}>
                {k.replace("_", " ")}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter category"
            value={category}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">All categories</option>
            {filterCategories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <label>
            From
            <input type="date" value={from} onChange={(e) => start(e.target.value)} />
          </label>
          <label>
            To
            <input type="date" value={to} onChange={(e) => end(e.target.value)} />
          </label>
        </div>
        {invalidRange ? (
          <p role="alert">From must be on or before To.</p>
        ) : (
          <>
            {!pending && !failed && months.length > 0 && (
              <section aria-label="Monthly totals" className="ledger-totals">
                <h3>Monthly totals</h3>
                <p className="text-caption text-muted">
                  All matching entries · net of refunds · transfers and card payments excluded
                </p>
                {months.map(({ month, income, spending, net }) => (
                  <div key={month}>
                    <strong>{monthLabel(month)}</strong>
                    {(
                      [
                        ["Income", income],
                        ["Spent", spending],
                        ["Net", net],
                      ] as const
                    ).map(([label, n]) => (
                      <span key={label}>
                        <small>{label}</small>
                        {formatMoney(Money.fromJSON(n))}
                      </span>
                    ))}
                  </div>
                ))}
              </section>
            )}
            {pending && (
              <div role="status" className="ledger-wait">
                Searching ledger…
              </div>
            )}
            {failed && (
              <p role="alert">
                Ledger changed or unavailable. Reload to refresh before making further edits.
              </p>
            )}
            {!pending && !failed && !rows.length && (
              <div className="ledger-empty" role="status">
                {view.ledger.length ? (
                  <>
                    <p>No matches. Clear the search or filter.</p>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setSearch("");
                        setFilter("");
                        start("");
                        end("");
                        choose("");
                        setOffset(0);
                      }}
                    >
                      Clear filters
                    </Button>
                  </>
                ) : (
                  <>
                    <h2>Your ledger is empty.</h2>
                    <p>Add a transaction above or start from a bank statement.</p>
                    <Link href="/imports" className="jv-button text-primary">
                      Import statement
                    </Link>
                  </>
                )}
              </div>
            )}
            <ul>
              {rows.map((row) => {
                const manual = manualById.get(row.id);
                const Icon = BigInt(row.amount.amount_minor) < 0n ? ArrowUpRight : ArrowDownLeft;
                return (
                  <li key={row.id}>
                    <Icon size={17} aria-hidden />
                    <div>
                      <strong>{row.description}</strong>
                      <p className="text-muted text-caption">
                        {formatDate(row.day)} · {row.category ?? row.kind} ·{" "}
                        {manual?.capture ? "Message · " + manual.capture.alias : row.account}
                        {manual?.supersededBy
                          ? " · Counted on statement only"
                          : row.excluded
                            ? " · Excluded"
                            : ""}
                      </p>
                    </div>
                    <span className="tabular-nums">{formatMoney(Money.fromJSON(row.amount))}</span>
                    {manual && !manual.supersededBy && (
                      <div className="record-actions">
                        <Button variant="ghost" disabled={busy} onClick={() => begin(manual)}>
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          disabled={busy}
                          onClick={() => {
                            if (window.confirm("Delete this manual transaction?"))
                              void save({ type: "erase", id: manual.id });
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {count > 20 && (
              <nav className="ledger-pages" aria-label="Transaction pages">
                <Button
                  variant="secondary"
                  disabled={offset === 0}
                  onClick={() => setOffset(offset - 20)}
                >
                  Previous
                </Button>
                <span role="status">
                  {offset + 1}–{offset + rows.length} of {count}
                </span>
                <Button
                  variant="secondary"
                  disabled={offset + rows.length >= count}
                  onClick={() => setOffset(offset + 20)}
                >
                  Next
                </Button>
              </nav>
            )}
          </>
        )}
      </section>
      {!!categories.length && (
        <details>
          <summary>Manage categories</summary>
          <p className="text-caption text-muted">
            Rename across manual entries. Matching names merge.
          </p>
          <form
            className="ledger-actions"
            onSubmit={(e) => {
              e.preventDefault();
              void save({
                type: "renameCategory",
                ...Object.fromEntries(new FormData(e.currentTarget)),
              });
            }}
          >
            <select name="category" aria-label="Existing category">
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <input
              name="name"
              required
              aria-label="New category name"
              maxLength={50}
              placeholder="New category name"
            />
            <Button type="submit" disabled={busy}>
              Rename
            </Button>
          </form>
        </details>
      )}
    </>
  );
}

function Capture({ view, busy, run }: Props) {
  const [pair, setPair] = useState<{ code: string; until: number }>();
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!pair) return;
    const timeout = window.setTimeout(
      () => {
        setPair(undefined);
        setNote("Phone review expired.");
      },
      Math.max(0, pair.until - Date.now()),
    );
    return () => window.clearTimeout(timeout);
  }, [pair]);
  const [queue, setQueue] = useState<Draft[]>([]);
  const accounts = view.plan.register.filter(
    (r) => r.details.kind === "bank" || r.details.kind === "card",
  );
  const today = istDate(view.asOf);
  const row = queue[0];
  function advance() {
    setQueue((items) => items.slice(1));
  }
  return (
    <section className="entry-form capture" aria-label="Message review">
      <h2>{row ? "Review transaction" : "Bank messages"}</h2>
      {!!accounts.length &&
        !view.plan.ownerSince &&
        !row &&
        typeof window !== "undefined" &&
        window.location.protocol === "https:" &&
        window.location.port === "8443" &&
        window.location.hostname.endsWith(".ts.net") && (
          <div className="space-y-2">
            {pair ? (
              <>
                <p>
                  Enter {pair.code} only in the companion on this enrolled phone. Valid for up to
                  two minutes.
                </p>
                <Button
                  disabled={busy}
                  onClick={async () => {
                    const next = (await run({ op: "phoneCheck" })) as
                      | { candidate?: Omit<Draft, "accountId" | "line">; waiting?: boolean }
                      | undefined;
                    if (next?.waiting) {
                      setNote("Waiting for the approved alert.");
                      return;
                    }
                    setPair(undefined);
                    if (!next?.candidate) {
                      setNote("Start a new phone review.");
                      return;
                    }
                    setQueue([{ ...next.candidate, accountId: "", line: 1 }]);
                    setNote("Phone candidate · Verify the transaction and select its account.");
                  }}
                >
                  Check for alert
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={async () => {
                    await run({ op: "phoneCancel" });
                    setPair(undefined);
                    setNote("Phone review closed.");
                  }}
                >
                  Cancel phone review
                </Button>
              </>
            ) : (
              <Button
                disabled={busy}
                onClick={async () => {
                  const next = (await run({ op: "phoneStart" })) as
                    { code: string; until: number } | undefined;
                  if (next?.code) {
                    setPair(next);
                    setNote("Only synthetic test alerts are eligible.");
                  }
                }}
              >
                Receive one phone alert
              </Button>
            )}
          </div>
        )}
      <p role="status" className="text-caption text-muted">
        {note}
      </p>
      {!accounts.length ? (
        <Link href="/accounts" className="text-primary">
          Add a bank or card nickname in Accounts first
        </Link>
      ) : pair ? null : !row ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            const area = event.currentTarget.querySelector("textarea")!;
            const batch = extractMessages(area.value, accounts, today);
            area.value = "";
            setQueue(batch.drafts);
            setNote(
              batch.overflow
                ? "Limit each batch to 20 lines and 4,000 characters."
                : batch.drafts.length +
                    " ready for review." +
                    (batch.skipped.length
                      ? " Skipped lines " +
                        batch.skipped.join(", ") +
                        ". Check the format and remove sensitive details."
                      : ""),
            );
          }}
        >
          <label>
            Paste up to 20 redacted alerts, one per line
            <textarea
              required
              rows={4}
              autoComplete="off"
              spellCheck={false}
              placeholder="[Payroll bank] INR 125 debited at Cafe on 2026-12-01"
            />
          </label>
          <p className="text-caption text-muted">
            Use a nickname in brackets. Leave out account numbers, codes and PINs. Only confirmed
            fields leave this device.
          </p>
          <details>
            <summary>Supported alert formats</summary>
            <p>[Payroll bank] Rs. 1,250 debited at Cafe on 01/12/2026</p>
            <p>INR 500 credited by Store on 2026-12-01</p>
            <p>
              Review each amount. A broker alert alone cannot establish holdings or a bank balance.
            </p>
          </details>
          <Button type="submit" disabled={busy}>
            Preview messages
          </Button>
        </form>
      ) : (
        <form
          key={row.line}
          className="space-y-2"
          onSubmit={async (event) => {
            event.preventDefault();
            const fields = Object.fromEntries(new FormData(event.currentTarget));
            const edited = {
              ...row,
              amount: String(fields.amount),
              date: String(fields.date),
              kind: String(fields.kind),
            };
            const matches = statementMatches(edited, view.matchIndex ?? view.ledger);
            if (
              (matches.length || possibleMatch(edited, view.matchIndex ?? view.ledger)) &&
              !window.confirm(
                "A ledger entry has the same signed amount near this date. Confirm only if this is a separate transaction.",
              )
            )
              return;
            if (
              (await run({
                op: "planning",
                revision: view.plan.revision,
                reviewedStatements: matches,
                change: { type: "capture", verified: true, ...fields },
              })) === true
            ) {
              advance();
              setNote("Transaction confirmed. Cash flow updated.");
            } else setNote("Could not confirm. Check for duplicates or a newer account review.");
          }}
        >
          <div className="capture-total">
            <span>
              Line {row.line} · {queue.length} remaining
            </span>
            <strong className="tabular-nums" data-kind={row.kind}>
              {row.kind === "expense" ? "−" : "+"}
              {formatMoney(exact(row.amount))}
            </strong>
          </div>
          {possibleMatch(row, view.matchIndex ?? view.ledger) && (
            <p role="alert">Possible duplicate. Check the ledger before confirming.</p>
          )}
          <div className="entry-fields">
            <label>
              Account
              <select required name="accountId" defaultValue={row.accountId}>
                <option value="">Select account</option>
                {accounts.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.details.name} · {r.details.kind}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Description
              <input
                required
                name="description"
                defaultValue={row.description}
                maxLength={50}
                pattern="[A-Za-z .&amp;'\-]+"
              />
            </label>
            <label>
              Amount (₹)
              <input
                name="amount"
                defaultValue={row.amount}
                required
                inputMode="decimal"
                pattern="(0|[1-9][0-9]{0,7})(\.[0-9]{1,2})?"
              />
            </label>
            <label>
              Type
              <select name="kind" defaultValue={row.kind}>
                <option value="expense">Expense</option>
                <option value="income">Income</option>
                <option value="refund">Refund</option>
              </select>
            </label>
            <label>
              Category
              <input name="category" required maxLength={50} placeholder="Choose a category" />
            </label>
            <label>
              Date
              <input type="date" name="date" defaultValue={row.date} required max={today} />
            </label>
          </div>
          <p className="text-caption text-muted">
            Check the transaction type. Skip transfers and card repayments. These entries affect
            cash flow only.
          </p>
          <div className="ledger-actions">
            <Button type="submit" disabled={busy}>
              Confirm transaction
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                advance();
                setNote("Skipped. Nothing saved.");
              }}
            >
              Skip
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setQueue([]);
                setNote("Unconfirmed messages cleared.");
              }}
            >
              Discard remaining
            </Button>
          </div>
          {queue.length > 1 && (
            <details open>
              <summary>Up next · {queue.length - 1}</summary>
              <ol>
                {queue.slice(1).map((item) => (
                  <li key={item.line} className="capture-total">
                    <span>
                      {item.description}
                      <small>
                        {formatDate(item.date)} ·{" "}
                        {accounts.find((a) => a.id === item.accountId)?.details.name ??
                          "Choose account"}
                      </small>
                    </span>
                    <span className="tabular-nums" data-kind={item.kind}>
                      {item.kind === "expense" ? "−" : "+"}
                      {formatMoney(exact(item.amount))}
                    </span>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </form>
      )}
    </section>
  );
}
