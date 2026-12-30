import { z } from "zod";
import { parse } from "csv-parse/sync";
import { isDate, istDate } from "@/lib/dates";
import { boundedCsv, spreadsheet } from "./containers";
import type { Format, Source } from "./templates";
import { pdfLines } from "./pdf-lines";

export class InvalidStatement extends Error {}
function check(value: unknown, message: string): asserts value {
  if (!value) throw new InvalidStatement(message);
}
const editable = z.strictObject({
  date: z.string().max(10),
  label: z.string().max(96),
  ref: z.string().max(32),
  amount: z.string().max(24),
  side: z.enum(["DR", "CR", ""]),
  balance: z.string().max(24),
  kind: z.enum(["EXPENSE", "INCOME", "TRANSFER", "PAYMENT", "REFUND", "REVERSAL", ""]),
  related: z.string().max(32),
});
export const nativeReview = z.strictObject({
  statementTotals: z
    .strictObject({
      start: z.string().refine(isDate),
      end: z.string().refine(isDate),
      opening: z.string().max(19),
      closing: z.string().max(19),
      debits: z.string().max(19),
      credits: z.string().max(19),
    })
    .optional(),
  alias: z.string().regex(/^[A-Z]{2,16}$/),
  verified: z.boolean(),
  edits: z.record(z.string().regex(/^[1-9]\d{0,2}$/), editable.partial()),
});
export type NativeReview = z.infer<typeof nativeReview>;
export type Fields = z.infer<typeof editable>;
export type Line = { page: number; line: number; cells: string[]; x?: number[] };
export type Extracted = {
  page: number;
  line: number;
  original: string[];
  fields: Fields;
  issues: string[];
  changed: string[];
};
export type Draft = {
  source: Source;
  start: string;
  end: string;
  opening: string;
  closing: string;
  debits?: string;
  credits?: string;
  rows: Extracted[];
};
const sensitive =
  /\b(?:otp|pin|mpin|cvv|cvc|upipin|secret|token|login|password|passcode|verification|authentication)\b|(?:\d[ -]*){13}/i;
const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const provider = {
  BANKA: /^bankabank(?:limited|ltd)?$/i,
  BANKB: /^bankb$/i,
  CARD: /^cardcard(?:s)?(?:premium)?$|^cardpremium$/i,
};

function date(text: string, format: Format, year?: string) {
  if (isDate(text)) return text;
  if (format === "xlsx" && /^[3-6]\d{4}$/.test(text))
    return new Date((Number(text) - 25569) * 86400000).toISOString().slice(0, 10);
  const m = /^(\d{1,2})[-/. ](\d{1,2}|[A-Za-z]{3})[-/. ](\d{4}|\d{2})$/.exec(text);
  if (!m) return "";
  let y = m[3]!;
  if (y.length === 2) {
    if (!year) return "";
    y = year.slice(0, 2) + y;
  }
  const month = /^\d+$/.test(m[2]!)
    ? Number(m[2])
    : "jan feb mar apr may jun jul aug sep oct nov dec".split(" ").indexOf(m[2]!.toLowerCase()) + 1;
  const value = y + "-" + String(month).padStart(2, "0") + "-" + m[1]!.padStart(2, "0");
  return isDate(value) ? value : "";
}
function money(text: string) {
  const s = text.trim().replace(/^(?:INR|Rs\.?|₹)\s*/i, "");
  if (
    !/^(?:0|[1-9]\d{0,15}|[1-9]\d?(?:,\d{2})*,\d{3}|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(s)
  )
    return "";
  return s.replaceAll(",", "");
}
const zero = (s: string) => s === "" || s === "-" || /^0(?:\.0{1,2})?$/.test(s);
const names: Record<string, string> = {
  date: "date",
  transactiondate: "date",
  txndate: "date",
  postingdate: "date",
  narration: "label",
  particulars: "label",
  description: "label",
  transactiondetails: "label",
  transactiondescription: "label",
  chqrefno: "ref",
  chqno: "ref",
  referenceno: "ref",
  refno: "ref",
  reference: "ref",
  chequeno: "ref",
  valuedt: "valueDate",
  valuedate: "valueDate",
  withdrawalamt: "debit",
  withdrawalamount: "debit",
  withdrawal: "debit",
  debit: "debit",
  debitamount: "debit",
  depositamt: "credit",
  depositamount: "credit",
  deposit: "credit",
  credit: "credit",
  creditamount: "credit",
  closingbalance: "balance",
  balance: "balance",
  runningbalance: "balance",
  outstanding: "balance",
  amount: "amount",
  amountinr: "amount",
  amountrs: "amount",
  drcr: "side",
  crdr: "side",
  debitcredit: "side",
};
function header(cells: string[], source: Source) {
  const keys = cells.map((c) => names[fold(c)] ?? "");
  if (!keys.includes("date") || !keys.includes("label")) return;
  const pair = keys.includes("debit") && keys.includes("credit");
  const single = keys.includes("amount") && (keys.includes("side") || source === "CARD");
  check(
    keys.every(Boolean) &&
      new Set(keys).size === keys.length &&
      (pair
        ? !keys.includes("amount") && !keys.includes("side")
        : single && !keys.includes("debit") && !keys.includes("credit")) &&
      (source === "CARD" || keys.includes("balance")) &&
      (source !== "BANKA" || pair),
    "Unrecognised or ambiguous transaction columns.",
  );
  return keys;
}
async function linesOf(bytes: Buffer, format: Format): Promise<Line[]> {
  if (format === "pdf") return pdfLines(bytes);
  let count = 0;
  const rows: string[][] =
    format === "xlsx"
      ? await spreadsheet(bytes, true)
      : parse(boundedCsv(new TextDecoder("utf8", { fatal: true }).decode(bytes), 150), {
          bom: true,
          relax_column_count: true,
          max_record_size: 1200,
          on_record: (row: string[]) => {
            check(++count <= 150 && row.length <= 32, "Too many source rows or columns.");
            return row;
          },
          trim: true,
        });
  check(rows.length <= 150, "Too many source rows.");
  return rows.map((cells, i) => ({ cells, page: 1, line: i + 1 }));
}
function align(line: Line, columns: string[], positions?: number[]) {
  const cells = Array<string>(columns.length).fill("");
  if (positions && line.x) {
    for (const [i, x] of line.x.entries()) {
      let nearest = 0;
      for (let j = 1; j < positions.length; j++)
        if (Math.abs(positions[j]! - x) < Math.abs(positions[nearest]! - x)) nearest = j;
      check(
        Math.abs(positions[nearest]! - x) < 32 && !cells[nearest],
        "Unclear PDF column alignment. Check the page locally.",
      );
      cells[nearest] = line.cells[i]!;
    }
  } else {
    check(line.cells.length <= columns.length, "Unexpected extra transaction columns.");
    line.cells.forEach((c, i) => {
      cells[i] = c;
    });
  }
  return Object.fromEntries(columns.map((c, i) => [c, cells[i]!]));
}

function extractRow(
  line: Line,
  col: Record<string, string>,
  draft: Draft,
  format: Format,
  changes: Partial<Fields> = {},
): Extracted {
  const { source } = draft;
  const problems: string[] = [];
  let side: Fields["side"] = "",
    amount = "";
  if ("debit" in col) {
    const debit = col.debit!,
      credit = col.credit!;
    check(zero(debit) || zero(credit), "Both debit and credit supplied on one row.");
    if (!zero(debit)) {
      side = "DR";
      amount = money(debit);
    }
    if (!zero(credit)) {
      side = "CR";
      amount = money(credit);
    }
  } else {
    const split = /^(.+?)\s*(DR|CR|Debit|Credit)$/i.exec(col.amount!);
    const tag = col.side || split?.[2] || "";
    check(!split || !col.side, "Ambiguous debit or credit notation.");
    side = /^(DR|debit)$/i.test(tag) ? "DR" : /^(CR|credit)$/i.test(tag) ? "CR" : "";
    amount = money(split?.[1] ?? col.amount!);
  }
  const label = col.label!;
  const reversal = /\b(?:reversal|reversed|rev)\b/i.test(label);
  const refund = /\brefund\b/i.test(label);
  const related = /(?:refund|reversal|reversed|rev)\s+(?:ref\s+)?([A-Z0-9-]{2,32})$/i
    .exec(label)?.[1]
    ?.toUpperCase();
  const kind: Fields["kind"] = reversal
    ? "REVERSAL"
    : refund
      ? "REFUND"
      : /\b(?:transfer|self)\b/i.test(label)
        ? ""
        : side === "DR"
          ? "EXPENSE"
          : source === "CARD" && /\bpayment\b/i.test(label)
            ? "PAYMENT"
            : source !== "CARD" && /\b(payroll|interest)\b/i.test(label)
              ? "INCOME"
              : "";
  const ref = col.ref?.toUpperCase() || "-";
  const fields: Fields = {
    date: date(col.date!, format, draft.start),
    label,
    ref,
    amount,
    side,
    balance: money(col.balance ?? ""),
    kind,
    related: refund || reversal ? (related ?? "") : "-",
    ...changes,
  };
  const f = fields;
  if (!isDate(f.date) || f.date < draft.start || f.date > draft.end) problems.push("posting date");
  if (!/^[A-Za-z][A-Za-z0-9 ./&'()-]{0,95}$/.test(f.label)) problems.push("description");
  if (!money(f.amount) || zero(money(f.amount))) problems.push("amount");
  if (!f.side) problems.push("direction");
  if (("balance" in col && !money(f.balance)) || (!("balance" in col) && f.balance))
    problems.push("balance");
  const reference = /^(?:-|[A-Z0-9][A-Z0-9-]{0,31})$/;
  if (!reference.test(f.ref)) problems.push("reference");
  if (
    !f.kind ||
    !(
      f.kind === "REVERSAL" ||
      (source !== "CARD" && f.kind === "TRANSFER") ||
      (f.side === "DR"
        ? f.kind === "EXPENSE"
        : f.kind === "REFUND" || f.kind === (source === "CARD" ? "PAYMENT" : "INCOME"))
    )
  )
    problems.push("classification");
  if (
    ["REFUND", "REVERSAL"].includes(f.kind)
      ? !reference.test(f.related) || f.related === "-"
      : f.related !== "-"
  )
    problems.push("original reference");
  check(
    ![f.label, f.ref, f.related].some((s) => sensitive.test(s)),
    "Remove sensitive fields before review.",
  );
  return {
    line: line.line,
    page: line.page,
    original: line.cells,
    fields: f,
    issues: problems,
    changed: Object.keys(changes),
  };
}

export async function extractNative(
  source: Source,
  format: Format,
  bytes: Buffer,
  review: NativeReview,
): Promise<Draft> {
  check(
    source !== "BROKERCSV" && !sensitive.test(review.alias),
    "Select an experimental bank layout and a non-sensitive alias.",
  );
  let lines: Line[];
  try {
    lines = await linesOf(bytes, format);
  } catch {
    throw new InvalidStatement(
      format === "pdf"
        ? "Unsupported or scanned PDF. Review a redacted copy with local OCR."
        : "Unsupported file. Use one visible sheet with literal cells or UTF-8 CSV.",
    );
  }
  const draft: Draft = { source, start: "", end: "", opening: "", closing: "", rows: [] };
  const pending: { line: Line; columns: Record<string, string> }[] = [];
  let columns: string[] | undefined, positions: number[] | undefined;
  let institution = false,
    ended = false,
    summary = false,
    declaredPages = 0,
    lastPage = 0;
  let debitCount: number | undefined, creditCount: number | undefined;
  function set(key: "opening" | "closing" | "debits" | "credits", value: string) {
    const v = money(value);
    check(v && (!draft[key] || draft[key] === v), "Missing or conflicting statement totals.");
    draft[key] = v;
  }
  // A transaction-only export must start with a supported header. The
  // explicitly supplied totals can never replace a conflicting issuer header.
  if (review.statementTotals) {
    const t = review.statementTotals;
    check(
      format === "csv" &&
        lines.length > 1 &&
        header(lines[0]!.cells, source) &&
        isDate(t.start) &&
        isDate(t.end),
      "Choose a CSV starting with the transaction header and enter the exact statement dates.",
    );
    draft.start = t.start;
    draft.end = t.end;
    set("opening", t.opening);
    set("closing", t.closing);
    set("debits", t.debits);
    set("credits", t.credits);
    institution = true;
  }
  for (const line of lines) {
    const cells = line.cells.map((s) => s.trim());
    while (cells.length && !cells.at(-1)) cells.pop();
    if (!cells.length) continue;
    check(
      cells.length <= 12 &&
        cells.every((c) => c.length <= 160 && !/[\x00-\x1f]|^[=+@]/.test(c) && !sensitive.test(c)),
      "Unsupported or sensitive content. Use a redacted copy.",
    );
    const parts = cells.filter(Boolean),
      text = parts.join(" ");
    if (review.statementTotals && line.line !== 1) {
      check(columns && pending.length < 100, "Too many transaction rows.");
      const values = align({ ...line, cells }, columns);
      check(
        values.date && values.label && date(values.date, format, draft.start),
        "Transaction-only CSV requires one complete dated transaction per row. Check line " +
          line.line +
          ".",
      );
      pending.push({ line: { ...line, cells }, columns: values });
      continue;
    }
    if (provider[source].test(fold(text))) {
      institution = true;
      continue;
    }
    if (
      /^statement of account$|^account statement$|^transaction details$|^domestic transactions$|^statement summary$/i.test(
        text,
      )
    )
      continue;
    if (/^currency\s*:?\s*INR$/i.test(text)) continue;
    const page = /^page\s*(?:no\.?)?\s*:?\s*(\d+)\s*(?:of|\/)\s*(\d+)$/i.exec(text);
    if (page) {
      check(
        Number(page[1]) === lastPage + 1 &&
          (!declaredPages || declaredPages === Number(page[2])) &&
          Number(page[2]) <= 10 &&
          Number(page[2]) > 0 &&
          (format !== "pdf" || line.page === Number(page[1])),
        "Page sequence is incomplete.",
      );
      lastPage++;
      declaredPages = Number(page[2]);
      continue;
    }
    const period =
      /^(?:statement (?:period|from)|period|billing (?:period|cycle)|from)\s*:?\s*(.+?)\s+(?:to|-)\s*:?\s+(.+)$/i.exec(
        text,
      );
    if (period) {
      const start = date(period[1]!, format),
        end = date(period[2]!, format);
      check(
        start && end && (!draft.start || (draft.start === start && draft.end === end)),
        "Invalid or conflicting statement periods.",
      );
      draft.start = start;
      draft.end = end;
      continue;
    }
    if (fold(text) === "openingbalancedrcountcrcountdebitscreditsclosingbalance") {
      check(source === "BANKA" && !summary, "Unexpected statement summary.");
      summary = true;
      continue;
    }
    if (summary) {
      check(
        parts.length === 6 && /^\d+$/.test(parts[1]!) && /^\d+$/.test(parts[2]!),
        "Incomplete statement summary.",
      );
      set("opening", parts[0]!);
      set("debits", parts[3]!);
      set("credits", parts[4]!);
      set("closing", parts[5]!);
      debitCount = Number(parts[1]);
      creditCount = Number(parts[2]);
      summary = false;
      ended = true;
      continue;
    }
    const metric =
      /^(opening balance|closing balance|previous balance|total amount due|total debits|total credits|payments and credits|purchases and charges)\s*:?\s+(.+)$/i.exec(
        text,
      );
    if (metric) {
      const k = metric[1]!.toLowerCase();
      check(
        source === "CARD" ||
          ![
            "previous balance",
            "total amount due",
            "payments and credits",
            "purchases and charges",
          ].includes(k),
        "Incorrect provider summary.",
      );
      set(
        k === "opening balance" || k === "previous balance"
          ? "opening"
          : k === "total debits" || k === "purchases and charges"
            ? "debits"
            : k === "total credits" || k === "payments and credits"
              ? "credits"
              : "closing",
        metric[2]!,
      );
      continue;
    }
    const found = header(cells, source);
    if (found) {
      check(
        !columns || columns.join() === found.join(),
        "Transaction columns changed between pages.",
      );
      columns = found;
      positions = line.x;
      continue;
    }
    check(
      columns && !ended && pending.length < 100,
      "Unrecognised statement line " + line.line + ". Check the layout.",
    );
    const values = align({ ...line, cells }, columns, positions);
    if (
      !values.date &&
      values.label &&
      Object.entries(values).every(([k, v]) => k === "label" || !v)
    ) {
      const previous = pending.at(-1);
      check(previous && previous.line.page === line.page, "Unattached description continuation.");
      previous.columns.label += " " + values.label;
      previous.line.cells.push(values.label);
      continue;
    }
    check(values.date && values.label, "Incomplete transaction at line " + line.line + ".");
    pending.push({ line: { ...line, cells }, columns: values });
  }
  check(
    institution &&
      pending.length &&
      draft.start &&
      draft.end &&
      draft.start <= draft.end &&
      draft.end <= istDate(new Date().toISOString()) &&
      draft.opening &&
      draft.closing &&
      !summary,
    "Check issuer, period, opening and closing balances and transaction table.",
  );
  check(
    declaredPages === lastPage &&
      (!declaredPages || format !== "pdf" || declaredPages === lines.at(-1)?.page),
    "Page sequence is incomplete.",
  );
  check(
    source !== "CARD" || (draft.debits && draft.credits),
    "Card summaries require separate purchase and credit totals.",
  );
  check(
    Object.keys(review.edits).every((k) => Number(k) <= pending.length),
    "Unknown row correction.",
  );
  draft.rows = pending.map(({ line, columns }, i) =>
    extractRow(line, columns, draft, format, review.edits[i + 1]),
  );
  if (debitCount !== undefined) {
    check(
      debitCount + (creditCount ?? 0) === draft.rows.length,
      "Statement transaction counts do not match.",
    );
    if (
      draft.rows.every((r) => r.fields.side) &&
      debitCount !== draft.rows.filter((r) => r.fields.side === "DR").length
    )
      for (const row of draft.rows)
        row.issues.push(
          "direction · expected " + debitCount + " debits and " + creditCount + " credits",
        );
  }
  return draft;
}
