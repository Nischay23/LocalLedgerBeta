import { Money } from "@/lib/money";
import { daysBetween } from "@/lib/dates";
import type { Dataset, Transaction } from "@/modules/finance/schema";
import type { Batch } from "./statement";
import { sources } from "./templates";

type Entry = Batch["entries"][number];
export function mapping(b: Pick<Batch, "source" | "account">) {
  return {
    id: "statement/" + b.source + "/" + b.account,
    name: sources[b.source] + " · " + b.account,
  };
}

function classify(row: Entry, byKey: Map<string, Entry>): Transaction["kind"] {
  const original = row.adjusts ? byKey.get(row.adjusts) : undefined;
  switch (row.kind) {
    case "INCOME":
      return "income";
    case "EXPENSE":
      return "expense";
    case "REFUND":
      return "refund";
    case "PAYMENT":
      return "card_payment";
    case "REVERSAL":
      if (!original) throw new Error("Missing reversal target");
      if (original.kind === "INCOME") return "income";
      if (original.kind === "EXPENSE") return "refund";
      if (original.kind === "PAYMENT") return "card_payment";
      return "transfer";
    default:
      return "transfer"; // trades reallocate capital and do not create earned income
  }
}

function overlap(a: Batch, b: Batch) {
  const keys = (x: Batch, y: Batch) =>
    x.entries
      .filter((r) => r.date >= y.start && r.date <= y.end)
      .map((r) => r.duplicateOf ?? r.key)
      .sort();
  if (a.end < b.start || b.end < a.start) return true;
  // Align balances at the first shared day, including partial overlaps.
  const boundary = a.start > b.start ? a.start : b.start;
  const balance = (b: Batch) =>
    b.entries
      .filter((r) => r.date >= boundary)
      .reduce(
        (n, r) => n - BigInt(r.minor) * (b.source === "CARD" ? -1n : 1n),
        BigInt(b.calculated),
      );
  return balance(a) === balance(b) && JSON.stringify(keys(a, b)) === JSON.stringify(keys(b, a));
}

// Reject inconsistent coverage before committing. A different reference on an
// already covered day cannot silently expand a balanced statement.
export function conflict(batch: Batch, previous: Batch[]) {
  const id = mapping(batch).id;
  if (batch.parser >= 2) {
    if (
      previous.some(
        (b) =>
          b.source === batch.source &&
          b.account !== batch.account &&
          b.start === batch.start &&
          b.end === batch.end &&
          b.calculated === batch.calculated &&
          b.entries.length === batch.entries.length &&
          b.entries.every(
            (r, i) =>
              r.minor === batch.entries[i]?.minor &&
              r.date === batch.entries[i]?.date &&
              r.label === batch.entries[i]?.label,
          ),
      )
    )
      return "The same statement appears under another alias. Check the account mapping.";
    const known = new Set(
      previous
        .filter((b) => b.source === batch.source && b.account !== batch.account)
        .flatMap((b) => b.entries.map((r) => r.identity)),
    );
    if (batch.entries.some((r) => r.ref !== "-" && known.has(r.identity)))
      return "Another account alias already contains this referenced transaction. Check the account mapping.";
  }
  if (batch.entries.some((r) => r.duplicateOf?.startsWith(batch.fileHash + "-")))
    return "A duplicate inside this file changes its balance. Correct the statement before confirming.";
  if (previous.some((b) => mapping(b).id === id && !overlap(batch, b)))
    return "Overlapping statement rows disagree. Review references and duplicate decisions.";
  // Bound the entire journal, including opposite signs, before Money arithmetic.
  let total = 0n;
  for (const b of [...previous, batch]) {
    total += BigInt(b.calculated);
    for (const r of b.entries) if (!r.duplicateOf) total += BigInt(r.minor.replace("-", ""));
  }
  if (total > 9000000000000000000n) return "Combined amounts exceed the supported workspace limit.";
}

// Immutable sources are the write model. Produce the same canonical Dataset
// for every reader without a second copy of monetary state to synchronise.
export function unify(seed: Dataset, batches: Batch[]): Dataset {
  if (!batches.length) return seed;
  const d: Dataset = {
    ...seed,
    accounts: [...seed.accounts],
    sources: [...seed.sources],
    snapshots: [...seed.snapshots],
    transactions: [...seed.transactions],
    categories: [
      ...seed.categories,
      { id: "statement/income", name: "Statement income", group: "income" },
      { id: "statement/spend", name: "Unclassified statement expenses", group: "unclassified" },
    ],
  };
  const links = new Map<string, Transaction[]>();
  const groups = new Map<string, Batch[]>();
  for (const batch of batches) {
    const { id } = mapping(batch);
    const group = groups.get(id) ?? [];
    group.push(batch);
    groups.set(id, group);
  }
  for (const [id, group] of groups) {
    group.sort((a, b) => a.end.localeCompare(b.end) || a.fileHash.localeCompare(b.fileHash));
    const last = group.at(-1)!;
    const { name } = mapping(last);
    const card = last.source === "CARD",
      broker = last.source === "BROKERCSV";
    const observedAt = last.end + "T00:00:00+05:30";
    const freshnessKind = card ? "card_ledger" : broker ? "manual_balance" : "bank_balance";
    const base = { institutionName: sources[last.source], maskedRef: last.account, sourceId: id };
    const source = {
      sourceType:
        last.format === "pdf"
          ? ("statement_pdf" as const)
          : last.format === "xlsx"
            ? ("xlsx_import" as const)
            : ("csv_import" as const),
      label: name + " · " + last.format.toUpperCase() + " · " + last.end,
    };
    // Older journals may predate overlap checks. Keep the source visible
    // without allowing disputed rows or balances into canonical calculations.
    if (group.some((b, i) => conflict(b, group.slice(0, i)))) {
      d.sources.push({
        id,
        name,
        kind: "manual",
        connectionState: "manual_import",
        lastSyncedAt: null,
        freshnessKind,
        note: "Excluded pending review of inconsistent statement coverage or amounts.",
      });
      d.accounts.push({
        ...base,
        id,
        name,
        kind: card ? "credit_card" : broker ? "broker_cash" : "bank",
      });
      continue;
    }
    const warnings: string[] = [];
    if (card) warnings.push("Payment due date and minimum are unknown.");
    if (broker) warnings.push("Only settled cash is valued. Holdings need quantities and prices.");
    const periods = [...group].sort((a, b) => a.start.localeCompare(b.start));
    let through = periods[0]!.end;
    for (const b of periods) {
      if (daysBetween(through, b.start) > 1)
        warnings.push("Gap between " + through + " and " + b.start + ".");
      if (b.end > through) through = b.end;
    }
    d.sources.push({
      id,
      name,
      kind: card ? "card_statement" : broker ? "manual" : "bank_statement",
      connectionState: "manual_import",
      lastSyncedAt: observedAt,
      freshnessKind,
      note: warnings.join(" "),
    });
    d.accounts.push({
      ...base,
      id,
      name: broker ? name + " cash" : name,
      kind: card ? "credit_card" : broker ? "broker_cash" : "bank",
    });
    d.snapshots.push({
      id,
      accountId: id,
      kind: card ? "outstanding" : "balance",
      value: Money.fromMinor(last.calculated),
      observedAt,
      source,
      freshnessKind,
    });
    if (broker) {
      const holding = id + "/holdings";
      d.accounts.push({ ...base, id: holding, name: name + " holdings", kind: "broker_holdings" });
      d.snapshots.push({
        id: holding,
        accountId: holding,
        kind: "valuation",
        value: null,
        missingInputs: ["opening positions", "market prices"],
        observedAt,
        source,
        freshnessKind: "market_price",
      });
    }
    const byKey = new Map(
      group.flatMap((b) => b.entries.filter((r) => !r.duplicateOf).map((r) => [r.key, r] as const)),
    );
    for (const b of group)
      for (const row of b.entries) {
        if (row.duplicateOf) continue;
        const kind = classify(row, byKey);
        const transaction: Transaction = {
          id: id + "/" + row.key,
          accountId: id,
          postedDate: row.date,
          amount: Money.fromMinor(row.minor),
          description:
            (row.displayLabel ?? row.label) +
            " · " +
            row.kind +
            (row.units ? " " + row.units + " units" : "") +
            " · " +
            b.format.toUpperCase() +
            " " +
            b.fileHash.slice(0, 8) +
            " row " +
            row.position,
          kind,
          status: "posted",
          categoryId:
            kind === "income"
              ? "statement/income"
              : kind === "expense" || kind === "refund"
                ? "statement/spend"
                : null,
          ...(row.kind === "TRANSFER" || row.kind === "PAYMENT"
            ? { linkId: id + "/" + row.key }
            : {}),
        };
        d.transactions.push(transaction);
        if (transaction.linkId && row.ref !== "-") {
          const key = row.date + "/" + row.ref;
          const pair = links.get(key) ?? [];
          pair.push(transaction);
          links.set(key, pair);
        }
      }
  }
  for (const [key, pair] of links) {
    const [a, b] = pair;
    if (
      pair.length === 2 &&
      a &&
      b &&
      a.accountId !== b.accountId &&
      a.amount.add(b.amount).isZero()
    ) {
      a.linkId = b.linkId = "pair/" + key;
      if (a.kind === "card_payment" || b.kind === "card_payment") a.kind = b.kind = "card_payment";
    }
  }
  return d;
}
