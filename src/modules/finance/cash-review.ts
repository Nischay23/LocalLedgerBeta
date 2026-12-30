import { z } from "zod";
import { isDate, istDate } from "@/lib/dates";
import { Money } from "@/lib/money";
import type { Dataset } from "./schema";

export const amount = z.string().regex(/^(0|[1-9]\d{0,8})(\.\d{1,2})?$/);
export const cashInput = z.strictObject({
  scope: z.string().regex(/^[0-9a-f]{64}$/),
  balances: z
    .array(z.strictObject({ id: z.string().min(1).max(150), amount }))
    .min(1)
    .max(32),
  reserve: amount,
  payday: z.string().refine(isDate),
});
export const cashRecord = cashInput.extend({ confirmedAt: z.iso.datetime() });
type RecordData = z.output<typeof cashRecord>;

export function exact(value: string) {
  const [whole, part = ""] = value.split(".");
  return Money.fromMinor(BigInt(whole!) * 100n + BigInt(part.padEnd(2, "0")));
}

// A review supersedes a closing balance for the same account. It is never
// an additional asset or a ledger posting. Preserve the original statements.
export function reviewCash<T extends Dataset>(
  data: T,
  saved: RecordData | undefined,
  scope: string,
) {
  const accounts = data.accounts
    .filter((a) => a.kind === "bank")
    .map((a) => ({ id: a.id, name: a.id === "journal" ? "Other cleared cash" : a.name }));
  if (!accounts.length) accounts.push({ id: "journal", name: "Cleared bank balance" });
  const matches =
    data.datasetId === "personal" &&
    saved &&
    saved.scope === scope &&
    saved.balances.length === accounts.length &&
    accounts.every((a) => saved.balances.some((b) => b.id === a.id));
  const review = matches ? saved : null;
  const cash = { scope, accounts, review };
  if (!review) return { data, cash };
  const manual = !data.accounts.some((a) => a.kind === "bank");
  const observedAt = istDate(review.confirmedAt) + "T00:00:00+05:30";
  const snapshots: Dataset["snapshots"] = review.balances.map(({ id, amount }) => ({
    id: "verified/" + id,
    accountId: id,
    kind: "balance",
    value: exact(amount),
    observedAt,
    source: { sourceType: "manual", label: "Owner-confirmed cleared balance" },
    freshnessKind: "bank_balance",
    basis: "manual",
  }));
  const projected: T = {
    ...data,
    accounts: manual
      ? [
          ...data.accounts,
          {
            id: "journal",
            name: "Cleared bank balance",
            kind: "bank",
            sourceId: "journal",
            institutionName: "Manual",
            maskedRef: "—",
          },
        ]
      : data.accounts,
    sources: manual
      ? [
          ...data.sources,
          {
            id: "journal",
            name: "Cleared bank balance",
            kind: "manual",
            connectionState: "manual_import",
            lastSyncedAt: observedAt,
            freshnessKind: "bank_balance",
          },
        ]
      : data.sources,
    snapshots: [
      ...data.snapshots.filter((s) => !accounts.some((a) => a.id === s.accountId)),
      ...snapshots,
    ],
    settings: {
      ...data.settings,
      nextPaydayDate: review.payday,
      protectedBuffer: exact(review.reserve),
      settingsConfirmedAt: observedAt,
    },
  };
  return { data: projected, cash };
}
