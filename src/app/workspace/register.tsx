import { Landmark, CreditCard, ReceiptText, ShieldCheck, ChartPie } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatInstantIST, formatDate, istDate } from "@/lib/dates";
import { assets, details, type Details } from "@/modules/finance/register";
import { parseNavRow, navValue, selectNav } from "@/modules/finance/nav";
import { activitySummary, replay, readActivityFile } from "@/modules/finance/activity";
import { formatMoney, Money } from "@/lib/money";
import { exact } from "@/modules/finance/cash-review";
import type { Plan } from "@/modules/planning/plan";

type Kind = Details["kind"];
const titles = {
  bank: "Bank accounts",
  loan: "Loans and EMIs",
  card: "Credit cards",
  holding: "Investment valuations",
  policy: "Insurance premiums",
};
const guides = {
  loan: "Record outstanding principal and the next unpaid instalment. Update both after each payment. Planning uses your scenario rate.",
  bank: "Add a nickname for each bank without a statement. Then confirm cleared balances, reserve and payday below. Changing accounts resets the cash review.",
  card: "Use the last bill and current unbilled spend. Exclude credit limits. A statement from the same provider replaces manual records in totals.",
  holding:
    "Enter one dated value per position. For BrokerCSV, exclude settled cash and any positions listed separately. Leave unknown values blank. A snapshot cannot establish returns.",
  policy:
    "Record each premium once. Unpaid premiums enter the spending calculation. Coverage and claims cannot be inferred.",
};
const labels: Record<string, string> = {
  name: "Nickname",
  provider: "Provider",
  asset: "Asset class",
  asOf: "As of",
  statement: "Statement date",
  due: "Due date",
  billed: "Bill total (₹)",
  outstanding: "Outstanding principal (₹)",
  emi: "Next EMI (₹)",
  minimum: "Minimum due (₹)",
  paid: "Already paid (₹)",
  unbilled: "Unbilled (₹)",
  value: "Market value (₹)",
  schemeCode: "Scheme code",
  fundUnits: "Units",
  nav: "Owner-entered NAV (₹)",
  premium: "Premium (₹)",
  cover: "Cover (₹)",
  coverTarget: "Cover target (₹)",
  renewal: "Renewal date",
  nominee: "Nominee nickname",
  status: "Payment status",
};
function Summary({ d }: { d: Details }) {
  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(d)) {
    if (["kind", "name", "activity"].includes(key)) continue;
    const label = labels[key]!.replace(" (₹)", "");
    fields[label] =
      value == null
        ? "Unknown"
        : ["due", "asOf", "renewal", "statement"].includes(key)
          ? formatDate(value)
          : labels[key]?.endsWith("(₹)") && key !== "nav"
            ? formatMoney(exact(value))
            : key === "nav"
              ? "₹" + value
              : value;
  }
  if (d.kind === "policy") {
    for (const label of ["Cover", "Cover target", "Renewal date", "Nominee nickname"])
      fields[label] ??= "Not recorded";
    if (d.cover && d.coverTarget) {
      const gap = exact(d.coverTarget).amountMinor - exact(d.cover).amountMinor;
      fields["Cover review"] =
        gap > 0n ? formatMoney(Money.fromMinor(gap)) + " short" : "Target met";
    }
  }
  if (d.kind === "holding") {
    const a = d.activity ? replay(d) : null;
    fields["Invested incl. fees"] = a ? formatMoney(exact(a.invested)) : "Unknown";
    // The replay service returns a signed amount with exactly two minor digits.
    fields["Total gain or loss"] = a
      ? formatMoney(Money.fromMinor(BigInt(a.gain.replace(".", ""))))
      : "Unknown";
  }
  return (
    <dl className="register-facts">
      {Object.entries(fields).map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
export function Register({
  kind,
  plan,
  busy,
  run,
  asOf,
}: {
  kind: Kind;
  plan: Plan;
  busy: boolean;
  asOf: string;
  run: (cmd: { op: string; [key: string]: unknown }) => Promise<unknown>;
}) {
  const rows = plan.register.filter((r) => r.details.kind === kind);
  const [active, setActive] = useState<string | null>(null);
  const [draft, setDraft] = useState<Details | null>(null);
  const [error, setError] = useState("");
  const [fromNav, setFromNav] = useState(false);
  const [scheme, setScheme] = useState("");
  const [lookup, setLookup] = useState("");
  const old = rows.find((r) => r.id === active);
  const defaults: Record<string, string | null> = old?.details ?? {};
  const end = () => {
    setActive(null);
    setFromNav(false);
    setScheme("");
    setLookup("");
    setDraft(null);
    setError("");
  };
  const save = async (change: unknown) => {
    if (await run({ op: "planning", revision: plan.revision, change })) end();
  };
  const select = (key: string, options: readonly string[]) => (
    <label>
      {labels[key]}
      <select required name={key} defaultValue={defaults[key] ?? ""}>
        <option value="">Choose…</option>
        {options.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
  const date = (key: string) => (
    <label>
      {labels[key]}
      <input
        required={key !== "renewal"}
        name={key}
        type="date"
        max={key === "due" || key === "renewal" ? undefined : istDate(asOf)}
        defaultValue={defaults[key] ?? ""}
      />
    </label>
  );
  const money = (key: string) => (
    <label key={key}>
      {labels[key]}
      {["value", "cover", "coverTarget"].includes(key) ? " · optional" : ""}
      <input
        name={key}
        required={!["value", "cover", "coverTarget"].includes(key)}
        inputMode="decimal"
        defaultValue={defaults[key] ?? ""}
        pattern="(0|[1-9][0-9]{0,8})([.][0-9]{1,2})?"
        title="Rupees with up to two decimal places"
      />
    </label>
  );
  const KindIcon = {
    bank: Landmark,
    card: CreditCard,
    loan: ReceiptText,
    policy: ShieldCheck,
    holding: ChartPie,
  }[kind];
  return (
    <section
      id={kind}
      className="entry-form register-section space-y-2"
      aria-labelledby={kind + "-title"}
    >
      <h2 id={kind + "-title"}>
        <KindIcon size={21} aria-hidden />
        {titles[kind]}
      </h2>
      <p className="text-caption text-muted">{guides[kind]}</p>
      {kind === "policy" && !rows.length && !active && (
        <p className="cover-empty">
          No policies recorded. Start with your renewal notice. Add a cover target to see any
          shortfall and use a nickname for the nominee.
        </p>
      )}
      {rows.some((row) => row.overlap) && (
        <p>
          Compare excluded records with your statement. Remove a verified duplicate or correct a
          mistaken provider. If the accounts are distinct at the same provider, leave the match
          unresolved. Spending room stays unknown.
        </p>
      )}
      {rows.map((row) => (
        <article key={row.id} className="border-t border-line pt-2 wrap-anywhere">
          <strong>{row.details.name}</strong>
          <Summary d={row.details} />
          {row.details.kind === "holding" && row.details.activity && (
            <p>{activitySummary(row.details, row.status === "fresh")}</p>
          )}
          <p className="text-caption text-muted">
            Manual · Owner confirmed {formatInstantIST(row.confirmedAt)} · {row.status}
          </p>
          <Button
            disabled={busy || !!active}
            variant="ghost"
            onClick={() => {
              setFromNav(row.details.kind === "holding" && !!row.details.schemeCode);
              setActive(row.id);
            }}
          >
            Correct {row.details.name}
          </Button>
          <Button
            disabled={busy || !!active}
            variant="ghost"
            onClick={() => {
              if (window.confirm("Remove " + row.details.name + " from this workspace?"))
                void save({ type: "unregister", id: row.id });
            }}
          >
            Remove {row.details.name}
          </Button>
        </article>
      ))}
      {!active ? (
        <Button
          variant={kind === "policy" || kind === "bank" ? "primary" : "secondary"}
          disabled={busy}
          onClick={() => setActive("new")}
        >
          Add {kind === "policy" ? "premium" : kind === "bank" ? "bank account" : kind}
        </Button>
      ) : (
        <>
          <form
            hidden={!!draft}
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              const values = Object.fromEntries(new FormData(e.currentTarget));
              if (kind === "policy")
                for (const key of ["cover", "coverTarget", "renewal", "nominee"])
                  if (!values[key]) delete values[key];
              if (typeof values.activity === "string") {
                if (values.activity.trim()) values.activity = values.activity.trim();
                else delete values.activity;
              }
              if (kind === "holding" && fromNav) {
                const price = parseNavRow(String(values.priceRow), istDate(asOf));
                delete values.priceRow;
                if (!price)
                  return setError(
                    "Check the six fields, positive NAV and date. Use one price row.",
                  );
                const value = navValue(String(values.fundUnits), price.nav);
                if (!value)
                  return setError(
                    "Check the unit count and position value. Values below one paise or above the supported range cannot be saved.",
                  );
                if (
                  rows.some(
                    (r) =>
                      r.id !== active &&
                      r.details.kind === "holding" &&
                      r.details.schemeCode === price.schemeCode,
                  )
                )
                  return setError(
                    "This scheme already has a valuation. Correct the existing holding instead.",
                  );
                if (
                  (defaults.schemeCode || lookup) &&
                  (defaults.schemeCode || lookup) !== price.schemeCode
                )
                  return setError("This row belongs to a different scheme. Check the scheme code.");
                if (defaults.schemeCode && defaults.asOf && defaults.asOf > price.asOf)
                  return setError("This price predates your current scheme valuation.");
                setScheme(price.scheme);
                Object.assign(values, {
                  asset: "Mutual fund",
                  value,
                  schemeCode: price.schemeCode,
                  asOf: price.asOf,
                  nav: price.nav,
                });
              }
              if (kind === "holding" && !values.value) delete values.value;
              const parsed = details.safeParse({
                kind,
                ...(kind === "holding" ? { value: null } : {}),
                ...values,
              });
              if (!parsed.success)
                return setError(
                  kind === "policy"
                    ? "Check the dates, nickname and premium. Leave unknown cover blank and enter a positive target."
                    : values.activity
                      ? "Check the mapped rows, unique references, FIFO units, date and closing value. Use complete history in date order."
                      : "Check the nickname, dates and amounts. Minimum and paid amounts cannot exceed the bill.",
                );
              if (
                rows.some(
                  (r) =>
                    r.id !== active &&
                    r.details.name.toLowerCase() === parsed.data.name.toLowerCase(),
                )
              )
                return setError("This nickname is already in use.");
              setError("");
              if (parsed.data.kind === "holding") {
                const id = replay(parsed.data)?.id;
                if (
                  defaults.activity &&
                  old?.details.kind === "holding" &&
                  (replay(old.details)?.id !== id || old.details.asset !== parsed.data.asset)
                )
                  return setError(
                    "Keep the original instrument and history when correcting this holding.",
                  );
                const aggregate = parsed.data.asset === "BrokerCSV holdings";
                if (
                  rows.some(
                    ({ details: d, id: key }) =>
                      key !== active &&
                      d.kind === "holding" &&
                      ((id && (replay(d)?.id === id || d.asset === "BrokerCSV holdings")) ||
                        (aggregate && d.activity)),
                  )
                )
                  return setError(
                    "Resolve duplicate instruments and aggregate BrokerCSV values before adding this history.",
                  );
              }
              setDraft(parsed.data);
            }}
          >
            <p>Use a nickname with letters, spaces or hyphens. No account numbers.</p>
            {kind === "holding" && (
              <>
                <label>
                  <input
                    type="checkbox"
                    disabled={!!defaults.schemeCode}
                    checked={fromNav}
                    onChange={(e) => {
                      setFromNav(e.target.checked);
                      setScheme("");
                      setError("");
                    }}
                  />{" "}
                  Value a mutual fund from a NAV row
                </label>
                {fromNav && (
                  <p className="text-caption text-muted">
                    Use one AMFI-format price row. Combine units across folios for this scheme.
                    Exclude units already counted in a portfolio total. The raw row stays in this
                    browser.
                  </p>
                )}
              </>
            )}
            <div className="entry-fields">
              <label>
                Nickname
                <input name="name" required maxLength={40} defaultValue={defaults.name ?? ""} />
              </label>
              {kind === "bank" && select("provider", ["BANKA", "BANKB", "Other"])}
              {kind === "holding" && !fromNav && select("asset", assets)}
              {kind === "holding" && fromNav && (
                <>
                  <label>
                    Report scheme code
                    <input
                      inputMode="numeric"
                      maxLength={6}
                      value={defaults.schemeCode ?? lookup}
                      readOnly={!!defaults.schemeCode}
                      onChange={(e) => setLookup(e.target.value)}
                    />
                  </label>
                  <label>
                    {plan.ownerSince ? "Find NAV in a report" : "Find NAV in a synthetic report"}
                    <input
                      key={lookup}
                      type="file"
                      accept=".txt,text/plain"
                      disabled={!/^[1-9]\d{5}$/.test(defaults.schemeCode ?? lookup)}
                      onChange={async (e) => {
                        const control = e.currentTarget;
                        const field = control.form?.elements.namedItem("priceRow");
                        const file = control.files?.[0];
                        if (!(field instanceof HTMLInputElement) || !file) return;
                        field.value = "";
                        try {
                          if (file.size > 8 * 1024 * 1024) throw Error();
                          const line = selectNav(
                            new TextDecoder("utf-8", { fatal: true }).decode(
                              await file.arrayBuffer(),
                            ),
                            defaults.schemeCode ?? lookup,
                            istDate(asOf),
                            defaults.asOf ?? "",
                          );
                          if (!control.isConnected || control.files?.[0] !== file || field.value)
                            return;
                          if (!line) throw Error();
                          field.value = line;
                          field.dispatchEvent(new Event("input", { bubbles: true }));
                          setError("");
                        } catch {
                          if (control.isConnected && control.files?.[0] === file)
                            setError(
                              "No unique current scheme row. Check report header, scheme, price and date.",
                            );
                        }
                      }}
                    />
                  </label>
                  <label>
                    NAV row
                    <input
                      name="priceRow"
                      key={lookup}
                      required
                      maxLength={320}
                      placeholder="990001;-;-;Demo Fund;12.3456;01-Jan-2025"
                      spellCheck={false}
                    />
                  </label>
                  <label>
                    Fund units
                    <input
                      name="fundUnits"
                      inputMode="decimal"
                      defaultValue={defaults.fundUnits ?? ""}
                      required
                      maxLength={16}
                    />
                  </label>
                </>
              )}
              {kind === "card" && select("provider", ["CARD", "Other"])}
              {kind !== "bank" && !fromNav && date("asOf")}
              {kind === "card" && date("statement")}
              {(kind === "card" || kind === "policy" || kind === "loan") && date("due")}
              {kind === "loan" && ["outstanding", "emi"].map(money)}
              {kind === "card" && ["billed", "minimum", "paid", "unbilled"].map(money)}
              {kind === "holding" && !fromNav && money("value")}
              {kind === "policy" && (
                <>
                  {money("premium")}
                  {money("cover")}
                  {money("coverTarget")}
                  {date("renewal")}
                  <label>
                    Nominee nickname · optional
                    <input
                      name="nominee"
                      maxLength={40}
                      defaultValue={defaults.nominee ?? ""}
                      pattern="[A-Za-z]+(?:[ \-][A-Za-z]+)*"
                      title="Letters, spaces and hyphens only"
                    />
                  </label>
                  {select("status", ["unpaid", "paid"])}
                </>
              )}
            </div>
            {kind === "holding" && (
              <details open={!!defaults.activity}>
                <summary>Reconcile investment activity · mapped CSV</summary>
                <p className="text-caption">
                  For stocks, ETFs or funds, enter a mapped closing row, then all events from zero
                  units. Use the same date and value above. No raw statements, account numbers or
                  contract notes.
                </p>
                <label>
                  Load mapped CSV · 8 KiB maximum
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={async (e) => {
                      const input = e.currentTarget,
                        file = input.files?.[0];
                      const field = input.form?.elements.namedItem("activity");
                      const form = input.form;
                      if (!file || !(field instanceof HTMLTextAreaElement) || !form) return;
                      if (field.value.trim()) {
                        input.value = "";
                        return setError("Clear the mapped rows first to replace them.");
                      }
                      const current = () =>
                        input.isConnected && !form.hidden && input.files?.[0] === file;
                      try {
                        if (file.size > 8192 || !/\.csv$/i.test(file.name)) throw Error();
                        const activity = readActivityFile(await file.arrayBuffer());
                        if (!current()) return;
                        if (!activity || field.value.trim()) throw Error();
                        field.value = activity;
                        setError("");
                        field.focus();
                      } catch {
                        if (current())
                          setError(
                            "Check the mapped CSV format, unique aliases, quantities and settlement amounts. Existing rows were preserved.",
                          );
                      } finally {
                        if (current()) input.value = "";
                      }
                    }}
                  />
                </label>
                <label>
                  Mapped investment rows
                  <textarea
                    name="activity"
                    maxLength={8192}
                    spellCheck={false}
                    rows={6}
                    className="w-full rounded-md border border-line bg-canvas p-2"
                    defaultValue={defaults.activity ?? ""}
                    placeholder={
                      "CDSL,INEDEMO00001,2025-01-01,10,15\n2024-01-01,IPO,10,100,2,A-ONE"
                    }
                  />
                </label>
                <p className="text-caption">
                  First row · CDSL, NSDL or NOTE, then ISIN, date, closing units and price. For AMFI
                  use the scheme code in place of ISIN. Events · date, action, units, gross rupees,
                  charges and unique alias. Use BUY, SELL, SIP, IPO, BONUS, SPLIT, DIVIDEND or FEE.
                  For a single BUY, SELL, SIP or IPO, optionally append execution price and net
                  settlement in rupees. Both must reconcile. Never enter pending applications.
                </p>
              </details>
            )}
            {error && <p role="alert">{error}</p>}
            <Button type="submit" disabled={busy}>
              Review {kind}
            </Button>
            <Button variant="ghost" onClick={end}>
              Cancel
            </Button>
          </form>
          {draft && (
            <div role="status" className="space-y-1 wrap-anywhere">
              <strong>{draft.name}</strong>
              {fromNav && <p>Check scheme and plan · {scheme}</p>}
              <Summary d={draft} />
              {draft.kind === "holding" && draft.activity && <p>{activitySummary(draft, false)}</p>}
              <p>
                Confirm these figures are accurate and counted only once. Same-provider bank or card
                statements take precedence.
              </p>
              <Button
                disabled={busy}
                onClick={() =>
                  save({ type: "register", verified: true, id: old?.id, details: draft })
                }
              >
                Confirm {kind}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => setDraft(null)}>
                Edit details
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
