import { createHash } from "node:crypto";
import { DEMO_NOW } from "@/lib/demo/config";
import { isDate, istDate, daysBetween } from "@/lib/dates";
import { headers, mappedHeaders, limit, type Source, type Format } from "./templates";
import { readRows } from "./containers";

import { InvalidStatement, type Draft, type NativeReview } from "./native";
export { InvalidStatement };
function requireValid(valid: unknown, message: string): asserts valid {
  if (!valid) throw new InvalidStatement(message);
}
export const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
function paise(value: string) {
  requireValid(
    /^(0|[1-9]\d{0,15})(\.\d{1,2})?$/.test(value),
    "Expected a non-negative INR amount with at most two decimal places.",
  );
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole + fraction.padEnd(2, "0"));
}
function rupees(value: string) {
  if (!value.includes(",")) return value;
  requireValid(
    /^[1-9]\d?(?:,\d{2})*,\d{3}(?:\.\d{1,2})?$/.test(value) ||
      /^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{1,2})?$/.test(value),
    "Invalid INR grouping.",
  );
  return value.replaceAll(",", "");
}
function statementDate(value: string) {
  return value.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, "$3-$2-$1");
}
const secretWords =
  /(\b(?:otp|mpin|pin|upipin|cvv|cvc)\b|password|passcode|verification|login|secret|token|authenticat)/i;
function normalize(
  original: string[],
  source: Source,
  start: string,
  end: string,
  position: number,
  mapped: boolean,
  native = false,
) {
  const error = "Check the mapping and values at row " + position + ".";
  const refPattern = native
    ? /^[A-Z0-9][A-Z0-9-]{0,31}$/
    : mapped
      ? /^[A-Z][A-Z-]{1,23}$/
      : /^D-[A-Z]{1,12}$/;
  let cells = original;
  if (mapped) {
    requireValid(original.length === 8 && !original.some((s) => secretWords.test(s)), error);
    const [day = "", text = "", reference = "", value = "", direction = "", , kind, link] =
      original;
    cells = [
      statementDate(day),
      reference,
      text,
      rupees(value),
      source === "BANKA" ? rupees(direction) : direction,
      kind!,
      link!,
    ];
  }
  const [date = "", ref = "", label = "", amount = "", side = "", extra = "", related = "-"] =
    cells;
  requireValid(
    cells.length === (source === "BROKERCSV" ? 6 : 7) &&
      isDate(date) &&
      date >= start &&
      date <= end &&
      (ref === "-" || refPattern.test(ref)) &&
      (native
        ? /^[A-Za-z][A-Za-z0-9 ./&'()-]{0,95}$/.test(label)
        : mapped
          ? /^[A-Za-z][A-Za-z .-]{0,47}$/.test(label)
          : /^Demo [A-Za-z ]{1,30}$/.test(label)),
    error,
  );
  let kind = extra,
    units = "",
    signed: bigint;
  if (source === "BROKERCSV") {
    requireValid(
      (side === "BUY" || side === "SELL") &&
        /^(0|[1-9]\d{0,8})(\.\d{1,6})?$/.test(extra) &&
        /[1-9]/.test(extra),
      error,
    );
    kind = side;
    units = extra.includes(".") ? extra.replace(/0+$/, "").replace(/\.$/, "") : extra;
    signed = paise(amount) * (kind === "BUY" ? -1n : 1n);
  } else {
    if (source === "BANKA") {
      requireValid((amount === "-") !== (side === "-"), error);
      signed = amount === "-" ? paise(side) : -paise(amount);
    } else {
      const [debit, credit] = source === "BANKB" ? ["DR", "CR"] : ["Debit", "Credit"];
      requireValid(side === debit || side === credit, error);
      signed = paise(amount) * (side === debit ? -1n : 1n);
    }
    const correction = kind === "REFUND" || kind === "REVERSAL";
    requireValid(correction ? refPattern.test(related) : related === "-", error);
    requireValid(
      kind === "REVERSAL" ||
        (signed < 0n
          ? kind === "EXPENSE"
          : kind === "REFUND" || kind === (source === "CARD" ? "PAYMENT" : "INCOME")) ||
        (source !== "CARD" && kind === "TRANSFER"),
      error,
    );
  }
  requireValid(signed !== 0n, error);
  const row = { date, ref, label, kind, related, units, minor: signed.toString() };
  return {
    ...row,
    position,
    cells: original,
    rowHash: hash(JSON.stringify(original)),
    identity: hash(JSON.stringify(row)),
  };
}
export async function parseStatement(source: Source, format: Format, content: string) {
  const bytes = Buffer.from(content, "base64");
  requireValid(
    bytes.length > 0 && bytes.length <= limit && bytes.toString("base64") === content,
    "Invalid file or size.",
  );
  let rows: string[][];
  try {
    rows = await readRows(bytes, format);
  } catch {
    throw new InvalidStatement("Invalid or unsupported file. Use the matching template.");
  }
  requireValid(rows.length >= 3 && rows.length <= 102, "Expected 1 to 100 data rows.");
  const [meta = [], columns = [], ...raw] = rows;
  const [marker, provider, account = "", first = "", last = "", from = "", to = "", currency] =
    meta;
  const mapped = marker === "MAPPED" && source !== "BROKERCSV";
  const header = mapped ? mappedHeaders[source] : headers[source];
  requireValid(
    meta.length === 8 &&
      (mapped || marker === "SYNTHETIC") &&
      provider === source &&
      (mapped
        ? /^[A-Z]{2,16}$/.test(account) && !secretWords.test(account)
        : /^DEMO-[A-Z]{1,6}$/.test(account)) &&
      currency === "INR" &&
      JSON.stringify(columns) === JSON.stringify(header.split(",")),
    "Source or column mapping does not match the template.",
  );
  const [start, end, opening, closing] = mapped
    ? ([statementDate(first), statementDate(last), rupees(from), rupees(to)] as const)
    : ([first, last, from, to] as const);
  requireValid(
    isDate(start) &&
      isDate(end) &&
      start <= end &&
      end <= istDate(mapped ? new Date().toISOString() : DEMO_NOW),
    "Invalid statement dates.",
  );
  let calculated = paise(opening);
  let previous = start;
  const entries = raw.map((cells, i) => {
    const row = normalize(cells, source, start, end, i + 3, mapped);
    calculated += BigInt(row.minor) * (source === "CARD" ? -1n : 1n);
    if (mapped) {
      requireValid(row.date >= previous, "Sort by posting date, oldest first.");
      requireValid(
        calculated === paise(rupees(cells[5]!)),
        "Running balance mismatch at row " + row.position + ".",
      );
      previous = row.date;
    }
    return { ...row, ...(mapped ? { balanceMinor: calculated.toString() } : {}) };
  });
  const difference = paise(closing) - calculated;
  return {
    source,
    format,
    account,
    start,
    end,
    opening,
    closing,
    calculated: calculated.toString(),
    difference: difference.toString(),
    fileHash: hash(bytes),
    parser: mapped ? 2 : 1,
    entries,
  };
}
export type Statement = Awaited<ReturnType<typeof parseStatement>>;
type Entry = Statement["entries"][number] & {
  origin?: { line: number; page: number; corrected: string[]; ownerTotals?: boolean };
};
export function reviewedStatement(
  draft: Draft,
  review: NativeReview,
  format: Format,
  bytes: Buffer,
) {
  const { source, start, end, opening, closing } = draft;
  requireValid(review.verified, "Check the extracted fields and confirm your review.");
  let previous = start,
    debits = 0n,
    credits = 0n;
  const entries = draft.rows.map(
    ({ fields: f, issues, original, page, line, changed }, i): Entry => {
      const n = i + 1;
      requireValid(!issues.length, "Check row " + n + " · " + issues.join(", ") + ".");
      requireValid(f.date >= previous, "Posting dates out of order at row " + n + ".");
      previous = f.date;
      const debit = f.side === "DR";
      const columns =
        source === "BANKA"
          ? debit
            ? [f.amount, "-"]
            : ["-", f.amount]
          : [f.amount, source === "CARD" ? (debit ? "Debit" : "Credit") : f.side];
      const row = normalize(
        [f.date, f.label, f.ref, ...columns, f.balance, f.kind, f.related],
        source,
        start,
        end,
        n,
        true,
        true,
      );
      const signed = BigInt(row.minor);
      if (debit) debits -= signed;
      else credits += signed;
      const balance = paise(opening) + (credits - debits) * (source === "CARD" ? -1n : 1n);
      if (f.balance)
        requireValid(
          paise(rupees(f.balance)) === balance,
          "Running balance mismatch at row " + n + ".",
        );
      return {
        ...row,
        cells: original,
        rowHash: hash(JSON.stringify(original)),
        origin: {
          line,
          page,
          corrected: changed,
          ...(review.statementTotals ? { ownerTotals: true } : {}),
        },
        ...(f.balance ? { balanceMinor: balance.toString() } : {}),
      };
    },
  );
  requireValid(
    (!draft.debits || paise(draft.debits) === debits) &&
      (!draft.credits || paise(draft.credits) === credits),
    "Printed debit or credit totals disagree with the rows.",
  );
  const calculated = paise(opening) + (credits - debits) * (source === "CARD" ? -1n : 1n);
  requireValid(
    calculated === paise(closing),
    "Activity does not reconcile to the closing balance.",
  );
  return {
    source,
    format,
    account: review.alias,
    start,
    end,
    opening,
    closing,
    entries,
    parser: 3,
    fileHash: hash(bytes),
    calculated: calculated.toString(),
    difference: "0",
    verification: {
      debits: debits.toString(),
      credits: credits.toString(),
      printedDebits: review.statementTotals ? null : (draft.debits ?? null),
      printedCredits: review.statementTotals ? null : (draft.credits ?? null),
      ...(review.statementTotals ? { ownerSummary: review.statementTotals } : {}),
    },
  };
}
type Posted = Entry & {
  journalDecision?: "linked" | "distinct";
  displayLabel?: string;
  key: string;
  duplicateOf: string | null;
  adjusts: string | null;
  reviewed: boolean;
};
export type Batch = Omit<Statement, "entries"> & { entries: Posted[] };
export type Choices = Record<string, string>;
export function reconcile(statement: Statement, history: Batch[], choices: Choices = {}) {
  const sameAccount = history.filter(
    (b) => b.source === statement.source && b.account === statement.account,
  );
  const posted = sameAccount.flatMap((b) => b.entries).filter((r) => !r.duplicateOf);
  const entries: Posted[] = [];
  const reviews: {
    position: number;
    candidates: { key: string; date: string; label: string; position: number }[];
  }[] = [];
  const problems: string[] = [];
  if (statement.difference !== "0")
    problems.push("Opening balance and activity do not match the closing balance.");
  const inconsistent = sameAccount.some(
    (b) =>
      (b.end === statement.end && paise(b.closing) !== paise(statement.closing)) ||
      (b.start === statement.start && paise(b.opening) !== paise(statement.opening)) ||
      (daysBetween(b.end, statement.start) === 1 &&
        paise(b.closing) !== paise(statement.opening)) ||
      (daysBetween(statement.end, b.start) === 1 && paise(statement.closing) !== paise(b.opening)),
  );
  if (inconsistent) problems.push("Statement balances conflict with an existing period.");
  let net = 0n;
  const usedMatches = new Set<string>();
  for (const row of statement.entries) {
    const { ref, date, minor, position, related } = row;
    const trusted = ref !== "-" && posted.find((r) => r.ref === ref);
    const current: Posted = {
      ...row,
      key: statement.fileHash + "-" + position,
      duplicateOf: null,
      adjusts: null,
      reviewed: false,
    };
    entries.push(current);
    if (trusted) {
      if (trusted.key.startsWith(statement.fileHash + "-"))
        problems.push("Repeated reference in the same statement at row " + position + ".");
      else if (trusted.identity !== row.identity)
        problems.push("Conflicting reference at row " + position + ".");
      else if (usedMatches.has(trusted.key))
        problems.push("The same earlier transaction was matched twice.");
      else {
        current.duplicateOf = trusted.key;
        usedMatches.add(trusted.key);
      }
      continue;
    }
    const candidates = posted.filter(
      (r) =>
        (ref === "-" ||
          r.ref === "-" ||
          ((statement.parser === 3 || r.origin) &&
            r.label.toLowerCase().replace(/[^a-z0-9]/g, "") ===
              row.label.toLowerCase().replace(/[^a-z0-9]/g, ""))) &&
        r.minor === minor &&
        Math.abs(daysBetween(r.date, date)) <= 1,
    );
    requireValid(candidates.length <= 25, "Too many candidate matches. Use stable references.");
    if (candidates.length) {
      const decision = choices[position];
      current.reviewed = true;
      if (!decision) {
        reviews.push({
          position,
          candidates: candidates.map(({ key, date, label, position }) => ({
            key,
            date,
            label,
            position,
          })),
        });
        continue;
      }
      if (decision !== "distinct") {
        requireValid(
          !usedMatches.has(decision) && candidates.some((r) => r.key === decision),
          "Review the matching rows again.",
        );
        current.duplicateOf = decision;
        usedMatches.add(decision);
        continue;
      }
    }
    if (related !== "-") {
      const target = posted.find((r) => r.ref === related && r.date <= date && r.related === "-");
      if (!target) {
        problems.push("Missing original at row " + position + ".");
        continue;
      }
      const prior = posted.filter((r) => r.adjusts === target.key);
      const remaining = prior.reduce((sum, r) => sum + BigInt(r.minor), BigInt(target.minor));
      const delta = BigInt(minor);
      const valid =
        row.kind === "REFUND"
          ? target.kind === "EXPENSE" && remaining + delta <= 0n
          : !prior.length && remaining === -delta;
      if (!valid) {
        problems.push("Invalid refund or reversal at row " + position + ".");
        continue;
      }
      current.adjusts = target.key;
    }
    posted.push(current);
    net += BigInt(minor);
  }
  return { batch: { ...statement, entries }, problems, reviews, net: net.toString() };
}
