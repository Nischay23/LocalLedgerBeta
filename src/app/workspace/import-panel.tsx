import { FileInput } from "lucide-react";
import { DEMO_NOW } from "@/lib/demo/config";
import { daysBetween, istDate, formatDate } from "@/lib/dates";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Money, formatMoney } from "@/lib/money";
import { formatInstantIST } from "@/lib/dates";
import {
  formats,
  limit,
  statementRequestLimit,
  sources,
  mappedHeaders,
  type Source,
} from "@/modules/imports/templates";
import type { ImportHistory, Preview, StatusReview } from "@/server/imports";
import type { Draft, NativeReview } from "@/modules/imports/native";
import { StatementReview } from "./statement-review";

const money = (value: string) => formatMoney(Money.fromMinor(value));
const field = "min-h-[44px] w-full rounded-md border border-muted bg-canvas px-1";
function TransactionList({
  rows,
  reviews = [],
}: {
  rows: ImportHistory[number]["rows"];
  reviews?: Preview["reviews"];
}) {
  return (
    <section aria-label="Statement rows" tabIndex={0} className="max-h-48 overflow-auto">
      <table className="w-full text-left text-caption">
        <thead>
          <tr>
            <th scope="col">Posting</th>
            <th scope="col">Amount and review</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item) => (
            <tr key={item.position} className="border-t border-line">
              <td className="py-2">
                {formatDate(item.date)} · {item.kind} · Row {item.position}
                <br />
                {item.displayLabel ?? item.label}
                {item.displayLabel && <div>Original · {item.label}</div>}
                {item.origin && (
                  <div>
                    Page {item.origin.page} · Line {item.origin.line} ·{" "}
                    {item.origin.ownerTotals ? "Owner totals" : "Statement totals"} ·{" "}
                    {item.origin.corrected.length
                      ? "Corrected · " + item.origin.corrected.join(", ")
                      : "Reviewed"}
                  </div>
                )}
                {item.ref !== "-" && <div>Reference · {item.ref}</div>}
                {item.related !== "-" && <div>Related · {item.related}</div>}
              </td>
              <td className="tabular-nums">
                {money(item.minor)}
                {item.balanceMinor !== undefined && <div>Balance · {money(item.balanceMinor)}</div>}
                {item.units && <div>{item.units} units</div>}
                {item.duplicateOf && <div>Duplicate</div>}
                {reviews.some((x) => x.position === item.position) && <div>Review needed</div>}
                {item.journalDecision && (
                  <div>{item.journalDecision === "linked" ? "Journal linked" : "Kept both"}</div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
type Props = {
  owner?: boolean;
  fixtures?: boolean;
  history: ImportHistory;
  busy: boolean;
  run: (body: {
    op: string;
    [key: string]: unknown;
  }) => Promise<
    | undefined
    | Preview
    | { draft: Draft; issue: string }
    | { saved: number }
    | { removed: boolean }
    | { statusReview: StatusReview }
    | { statusSaved: "void" | "undo" }
    | { error: string }
  >;
};
export function ImportPanel({ history, busy, run, fixtures = false, owner = false }: Props) {
  const [source, setSource] = useState<Source>("BANKA");
  const [file, setFile] = useState<File>();
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [issuer, setIssuer] = useState(false);
  const [totals, setTotals] = useState<NativeReview["statementTotals"]>();
  const [alias, setAlias] = useState("");
  const [draft, setDraft] = useState<{ draft: Draft; issue: string }>();
  const [native, setNative] = useState<NativeReview>();
  const [message, setMessage] = useState("");
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [journalChoices, setJournalChoices] = useState<Record<string, string>>({});
  const review = preview?.journalReview;
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [reading, setReading] = useState(false);
  const [status, setStatus] = useState<StatusReview>();
  const [feedback, setFeedback] = useState<{ id: string; message: string }>();
  function clear() {
    setStatus(undefined);
    setDraft(undefined);
    setNative(undefined);
    setPreview(undefined);
    setChoices({});
    setJournalChoices({});
    setLabels({});
    setMessage("");
  }
  async function submit(
    confirm = false,
    decisions = choices,
    corrections = labels,
    matches = journalChoices,
    checked = native,
  ) {
    if (!file) return;
    const format = file.name.split(".").pop()?.toLowerCase();
    if (!file.size || file.size > limit || !formats.some((f) => f === format)) {
      setMessage("Choose a CSV, XLSX or PDF up to 1 MiB.");
      return;
    }
    setReading(true);
    setMessage("");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 8192)
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      const input = issuer
        ? (checked ?? {
            alias,
            edits: {},
            verified: false,
            ...(totals && format === "csv" ? { statementTotals: totals } : {}),
          })
        : undefined;
      const body = {
        op: confirm ? "confirm" : "preview",
        source,
        format,
        content: btoa(binary),
        choices: decisions,
        journalChoices: matches,
        labels: corrections,
        ...(input ? { native: input } : {}),
        ...(confirm ? { until: preview?.until, proof: preview?.proof } : {}),
      };
      if (new TextEncoder().encode(JSON.stringify(body)).length > statementRequestLimit) {
        setMessage("File and corrections exceed the review limit. Use a shorter statement.");
        return;
      }
      const result = await run(body);
      if (!result || "error" in result) {
        if (!draft) clear();
        setMessage(result?.error ?? "Preview the file again.");
        return;
      }
      setNative(input);
      if ("draft" in result && result.draft) {
        setDraft({ draft: result.draft, issue: result.issue });
        setPreview(undefined);
        return;
      }
      if ("batch" in result) {
        setDraft(undefined);
        setPreview(result);
        setChoices(decisions);
        setJournalChoices(matches);
        setLabels(corrections);
        return;
      }
      if ("saved" in result) {
        clear();
        setMessage(
          "Confirmed · " +
            result.saved +
            (result.saved === 1 ? " new row saved." : " new rows saved."),
        );
      }
    } catch {
      clear();
      setMessage("Unable to read the selected file.");
    } finally {
      setReading(false);
    }
  }
  async function reviewStatus(
    id: string,
    action: StatusReview["action"],
    approval?: StatusReview["approval"],
  ) {
    setFeedback(undefined);
    setStatus(undefined);
    const result = await run({
      op: "statementStatus",
      id,
      action,
      ...(approval ? { approval } : {}),
    });
    if (result && "statusReview" in result) {
      setStatus(result.statusReview);
      return;
    }
    if (result && "statusSaved" in result) {
      clear();
      setFeedback({
        id,
        message:
          action === "void"
            ? "Statement voided. Original history preserved."
            : "Statement reinstated.",
      });
    } else
      setFeedback({
        id,
        message:
          result && "error" in result
            ? result.error
            : "Refresh and check import history before retrying.",
      });
  }
  const latest = history.filter(
    (b, i) =>
      !b.voidedAt &&
      !history.some(
        (other, j) =>
          !other.voidedAt &&
          b.account === other.account &&
          b.source === other.source &&
          (other.end > b.end || (b.end === other.end && j < i)),
      ),
  );
  const blocked = busy || reading;
  return (
    <section
      id="imports"
      className="min-w-0 space-y-1 rounded-lg border border-line bg-surface p-2"
    >
      <h2 className="text-lead font-semibold">
        <FileInput aria-hidden size={20} />
        Upload a statement
      </h2>
      <p className="text-caption text-muted">
        {owner
          ? "Redact account numbers and credentials before upload."
          : "Use synthetic statements only."}{" "}
        Up to 1 MiB and 100 transactions. Each provider and alias maps to one account in your
        private totals. Use the same alias for repeat statements.
        {!fixtures &&
          " Confirming a bank or card statement excludes manual accounts from that provider. Review balances again after import."}
      </p>
      {source !== "BROKERCSV" && (
        <details className="text-caption border-y border-line py-1">
          <summary className="cursor-pointer font-medium">
            Prepare a mapped {sources[source]} CSV
          </summary>
          <div className="space-y-1 py-1">
            <p>
              Native issuer files and scans are unverified. Start with these two lines, replacing
              the alias, dates and INR balances.
            </p>
            <code className="block break-all rounded-md bg-sunken p-1">
              MAPPED,{source},DAILY,01/01/2025,31/01/2025,100,90,INR
              <br />
              {mappedHeaders[source]}
            </code>
            <p>
              Use DD/MM/YYYY, oldest first. Keep the same uppercase alias and letter-only reference
              codes. Use a dash for a missing reference or unrelated row. Never include account
              numbers or credentials.
            </p>
            <p>
              {source === "BANKA"
                ? "Use a dash for the unused withdrawal or deposit."
                : source === "BANKB"
                  ? "Use DR for withdrawals and CR for deposits."
                  : "Use Debit for purchases and Credit for payments or refunds. Enter outstanding debt after each row."}{" "}
              Check every running balance.
            </p>
            <p>
              Kind must be EXPENSE, {source === "CARD" ? "PAYMENT" : "INCOME, TRANSFER"}, REFUND or
              REVERSAL. For a refund or reversal, give the original reference in Related.
            </p>
          </div>
        </details>
      )}
      <div className="grid gap-1 sm:grid-cols-2">
        <label>
          Statement source
          <select
            className={field}
            value={source}
            disabled={blocked}
            onChange={(e) => {
              setSource(e.target.value as Source);
              setTotals(undefined);
              setIssuer(false);
              setAlias("");
              clear();
            }}
          >
            {Object.entries(sources)
              .filter(([code]) => !owner || code !== "BROKERCSV")
              .map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
          </select>
        </label>
        <label
          className="min-w-0 statement-drop"
          data-dragging={dragging}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = blocked ? "none" : "copy";
            setDragging(!blocked);
          }}
          onDragLeave={(e) => {
            if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
              setDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (blocked || !picker.current) return;
            clear();
            const files = e.dataTransfer.files;
            if (files.length !== 1) {
              picker.current.value = "";
              setFile(undefined);
              setMessage("Drop one statement at a time.");
              return;
            }
            picker.current.files = files;
            setTotals(undefined);
            setFile(files[0]);
          }}
        >
          {owner ? "Redacted statement" : "Synthetic statement"}
          <span className="drop-hint" aria-hidden="true">
            {dragging ? "Release to select" : " or drop here"}
          </span>
          <input
            ref={picker}
            aria-label={owner ? "Redacted statement" : "Synthetic statement"}
            type="file"
            accept=".csv,.xlsx,.pdf"
            className="block w-full py-1 text-caption file:mr-1 file:rounded-sm file:bg-sunken file:p-1"
            disabled={blocked}
            onChange={(e) => {
              setTotals(undefined);
              setFile(e.target.files?.[0]);
              clear();
            }}
          />
        </label>
      </div>
      {source !== "BROKERCSV" && (
        <div className="space-y-1 py-1">
          <label className="flex min-h-[44px] items-center gap-1">
            <input
              type="checkbox"
              checked={issuer}
              disabled={blocked}
              onChange={(e) => {
                clear();
                setIssuer(e.target.checked);
                setTotals(undefined);
              }}
            />
            Read issuer layout · verify extracted fields
          </label>
          {issuer && (
            <>
              <p className="text-caption text-muted">
                Native bank compatibility is unverified. Use the same alias for this account on
                every import.
              </p>
              <label>
                Account alias · 2–16 letters
                <input
                  className={field}
                  autoComplete="off"
                  disabled={blocked}
                  value={alias}
                  maxLength={16}
                  onChange={(e) => {
                    clear();
                    setAlias(e.target.value.toUpperCase());
                  }}
                />
              </label>
              {file?.name.toLowerCase().endsWith(".csv") && (
                <>
                  <label className="flex min-h-[44px] items-center gap-1">
                    <input
                      type="checkbox"
                      checked={!!totals}
                      disabled={blocked}
                      onChange={(e) => {
                        clear();
                        setTotals(
                          e.target.checked
                            ? {
                                start: "",
                                end: "",
                                opening: "",
                                closing: "",
                                debits: "",
                                credits: "",
                              }
                            : undefined,
                        );
                      }}
                    />
                    CSV contains transaction rows only
                  </label>
                  {totals && (
                    <>
                      <p className="text-caption">
                        Use a CSV starting with column names. Copy these six figures from the
                        matching statement. Include zero totals explicitly. Card balances are
                        amounts owed.
                      </p>
                      <div className="entry-fields">
                        {(["start", "end", "opening", "closing", "debits", "credits"] as const).map(
                          (key) => (
                            <label key={key}>
                              {
                                {
                                  start: "Period start",
                                  end: "Period end",
                                  opening: "Opening balance",
                                  closing: "Closing balance",
                                  debits: "Total debits",
                                  credits: "Total credits",
                                }[key]
                              }
                              <input
                                className={field}
                                autoComplete="off"
                                required
                                disabled={blocked}
                                type={key === "start" || key === "end" ? "date" : "text"}
                                value={totals[key]}
                                onChange={(e) => {
                                  clear();
                                  setTotals({ ...totals, [key]: e.target.value });
                                }}
                              />
                            </label>
                          ),
                        )}
                      </div>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}
      {draft && native && (
        <StatementReview
          draft={draft.draft}
          issue={draft.issue}
          blocked={blocked}
          review={native}
          onReview={(next) => void submit(false, {}, {}, {}, next)}
          cancel={clear}
        />
      )}
      <div className="flex flex-wrap items-center gap-1">
        {!draft && (
          <Button
            disabled={
              blocked ||
              !file ||
              (issuer && !/^[A-Z]{2,16}$/.test(alias)) ||
              (!!totals &&
                file?.name.toLowerCase().endsWith(".csv") &&
                Object.values(totals).some((v) => !v))
            }
            variant="secondary"
            onClick={() => submit()}
          >
            Preview statement
          </Button>
        )}
        {fixtures && (
          <>
            <span className="text-caption">Samples</span>
            {formats.map((f) => (
              <a
                key={f}
                className="py-1 underline"
                download
                href={"/statements/" + source + "." + f}
              >
                {f.toUpperCase()}
              </a>
            ))}
          </>
        )}
      </div>
      <p role="status" data-notice={message.startsWith("Confirmed") ? "success" : "error"}>
        {message}
      </p>
      {preview && (
        <div className="statement-preview space-y-1 rounded-md bg-sunken">
          <h3 className="font-semibold">
            {preview.batch.account} · {preview.batch.entries.length}{" "}
            {preview.batch.entries.length === 1 ? "row" : "rows"} parsed
          </h3>
          <p className="text-caption">
            {formatDate(preview.batch.start)} – {formatDate(preview.batch.end)} · Opening ₹
            {preview.batch.opening} · Calculated {money(preview.batch.calculated)} · Closing ₹
            {preview.batch.closing}{" "}
            {source === "CARD" ? "debt" : source === "BROKERCSV" ? "cash" : ""}
          </p>
          <TransactionList rows={preview.batch.entries} reviews={preview.reviews} />
          {native && !preview.repeat && (
            <>
              <p className="text-caption">Owner reviewed · Closing balance reconciled</p>
              <Button
                variant="ghost"
                disabled={blocked}
                onClick={() => void submit(false, {}, {}, {}, { ...native, verified: false })}
              >
                Edit extracted fields
              </Button>
            </>
          )}
          {preview.batch.parser === 2 && (
            <p className="text-caption">
              All running balances checked ·{" "}
              {preview.batch.difference === "0"
                ? "Closing balance agrees"
                : "Check closing balance"}
            </p>
          )}
          {!preview.repeat &&
            !preview.reviews.length &&
            preview.batch.entries.some((row) => !row.duplicateOf) && (
              <details>
                <summary>Correct a description</summary>
                <form
                  className="ledger-actions"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    const key = String(form.get("position"));
                    const label = String(form.get("label")).trim();
                    const next = { ...labels };
                    if (label) next[key] = label;
                    else delete next[key];
                    void submit(false, choices, next);
                    event.currentTarget.reset();
                  }}
                >
                  <select name="position" aria-label="Row to correct">
                    {preview.batch.entries
                      .filter((row) => !row.duplicateOf)
                      .map((row) => (
                        <option key={row.position} value={row.position}>
                          #{row.position} · {row.label}
                        </option>
                      ))}
                  </select>
                  <input
                    name="label"
                    maxLength={40}
                    aria-label="Display description"
                    placeholder="Blank restores original"
                    pattern="[A-Za-z][A-Za-z .&amp;'\-]*"
                  />
                  <Button disabled={blocked} type="submit" variant="secondary">
                    Update preview
                  </Button>
                </form>
                <p className="text-caption">
                  The original stays intact. For amount or date errors, correct the source and
                  upload again.
                </p>
              </details>
            )}
          {preview.repeat ? (
            <p>Already imported. Confirmation records a repeat with zero new rows.</p>
          ) : (
            <p>
              New signed activity {money(preview.net)} ·{" "}
              {preview.batch.entries.filter((r) => r.duplicateOf).length} duplicates
            </p>
          )}
          {preview.problems.map((p) => (
            <p role="alert" key={p}>
              {p}
            </p>
          ))}
          {preview.reviews.length > 0 && (
            <p>{preview.reviews.length} rows need a decision. Recheck new activity after review.</p>
          )}
          {preview.reviews.slice(0, 1).map((r) => (
            <label className="block" key={r.position}>
              Review row {r.position}
              <select
                className={field}
                value=""
                disabled={blocked}
                onChange={(e) => submit(false, { ...choices, [r.position]: e.target.value })}
              >
                <option disabled value="">
                  Select a match or keep both
                </option>
                <option value="distinct">Separate transaction · keep both</option>
                {r.candidates.map((c) => (
                  <option key={c.key} value={c.key}>
                    Duplicate of {formatDate(c.date)} · {c.label} · row {c.position} ·{" "}
                    {c.key.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {review && (
            <fieldset className="space-y-2 border-y border-line py-3">
              <legend className="font-semibold">
                Possible journal match · row {review.position}
              </legend>
              <p>
                {review.label} · {formatDate(review.date)} · {money(review.minor)}
              </p>
              <p className="text-caption text-muted">
                Link only if this is the same transaction. The statement will count once and the
                original journal entry will become read-only.
              </p>
              <label className="block">
                Compare with manual entries and messages
                <select
                  className={field}
                  value=""
                  disabled={blocked}
                  onChange={(e) =>
                    void submit(false, choices, labels, {
                      ...journalChoices,
                      [review.position]: e.target.value,
                    })
                  }
                >
                  <option disabled value="">
                    Choose an entry or keep both
                  </option>
                  <option value="distinct">Different transaction · keep both</option>
                  {review.candidates.map((c, i) => (
                    <option key={c.id} value={c.id}>
                      Link #{i + 1} · {formatDate(c.date)} · {c.description} · {c.category} ·{" "}
                      {c.alias ?? "Manual"}
                    </option>
                  ))}
                </select>
              </label>
            </fieldset>
          )}
          {!!Object.keys(journalChoices).length && (
            <Button
              variant="ghost"
              disabled={blocked}
              onClick={() => void submit(false, choices, labels, {})}
            >
              Reset journal matches
            </Button>
          )}
          <p className="text-caption text-muted">
            {preview.repeat
              ? ""
              : "Maps to " +
                sources[source] +
                " · " +
                preview.batch.account +
                " in your private dashboard. "}
            Confirmation saves encrypted rows and a separately encrypted original.
          </p>
          <Button
            disabled={blocked || !!preview.problems.length || !!preview.reviews.length || !!review}
            onClick={() => submit(true)}
          >
            Confirm import
          </Button>
          <Button variant="ghost" disabled={blocked} onClick={clear}>
            Cancel preview
          </Button>
        </div>
      )}
      <h3 className="font-semibold">Import history · {history.length}</h3>
      {!history.length && <p className="text-caption text-muted">No statements confirmed yet.</p>}
      {latest.map((b) => (
        <p className="text-caption text-muted" key={b.id}>
          {sources[b.source]} · {b.account} · Latest statement ends {formatDate(b.end)} ·{" "}
          {daysBetween(b.end, istDate(fixtures ? DEMO_NOW : new Date().toISOString()))} days before{" "}
          {fixtures ? "the demo date" : "today"}
        </p>
      ))}
      {history.map((b) => (
        <details key={b.id} className="border-t border-line py-1">
          <summary className="cursor-pointer">
            {sources[b.source]} · {b.account} ·{" "}
            {b.voidedAt ? "Voided · Period ending" : "Reconciled through"} {formatDate(b.end)} ·{" "}
            {b.voidedAt ? "Excluded from totals" : b.accepted + " new"}
          </summary>
          <p className="my-1 text-caption text-muted">
            {formatInstantIST(b.createdAt)} · {b.format.toUpperCase()} · {b.parsed} parsed ·{" "}
            {b.parsed - b.accepted} duplicates · {b.reviewed} reviewed · {b.attempts - 1} repeat
            imports · Closing ₹{b.closing} · New activity {money(b.net)}
          </p>
          {b.events.map((event, i) => (
            <p className="text-caption text-muted" key={i}>
              {event.action === "void" ? "Voided" : "Reinstated"} · {formatInstantIST(event.at)}
            </p>
          ))}
          {feedback?.id === b.id && <p role="status">{feedback.message}</p>}
          {status?.id === b.id ? (
            <section className="entry-form space-y-1" aria-label="Review statement change">
              <h4 className="font-semibold">{b.voidedAt ? "Reinstate" : "Void"} this statement?</h4>
              <p>
                Included rows · {b.voidedAt ? 0 : status.rows} → {b.voidedAt ? status.rows : 0} ·
                Statement activity {money(status.net)}
              </p>
              <p>
                Latest statement balance ·{" "}
                {status.closingBefore === null ? "Unknown" : money(status.closingBefore)} →{" "}
                {status.closingAfter === null ? "Unknown" : money(status.closingAfter)}
              </p>
              <p>
                {status.linked} linked journal entries will{" "}
                {b.voidedAt ? "stop counting separately" : "count again"}. Review balances and
                payday again. Import history and any retained original stay encrypted.
              </p>
              {!b.voidedAt && (
                <p>Undo is available until your next planning, ledger or import change.</p>
              )}
              <Button
                disabled={blocked}
                onClick={() => reviewStatus(b.id, status.action, status.approval)}
              >
                {b.voidedAt ? "Confirm reinstatement" : "Confirm void"}
              </Button>
              <Button disabled={blocked} variant="ghost" onClick={() => setStatus(undefined)}>
                Cancel change
              </Button>
            </section>
          ) : (
            (!b.voidedAt || b.canUndo) && (
              <Button
                disabled={blocked || !!preview || !!draft}
                variant="secondary"
                onClick={() => reviewStatus(b.id, b.voidedAt ? "undo" : "void")}
              >
                {b.voidedAt ? "Undo void" : "Void statement"}
              </Button>
            )
          )}
          <TransactionList rows={b.rows} />
          {b.retained ? (
            <Button
              disabled={blocked}
              variant="secondary"
              onClick={async () => {
                if (
                  window.confirm(
                    "Remove the original file? Encrypted parsed rows and existing backups remain.",
                  )
                ) {
                  const result = await run({ op: "forgetOriginal", id: b.id });
                  if (result && "error" in result)
                    setMessage(result.error ?? "Statement unavailable.");
                }
              }}
            >
              Remove original
            </Button>
          ) : (
            <p>Original removed</p>
          )}
        </details>
      ))}
    </section>
  );
}
