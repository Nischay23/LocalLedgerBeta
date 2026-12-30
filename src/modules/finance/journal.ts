import { z } from "zod";
import { isDate, daysBetween } from "@/lib/dates";
import { Money } from "@/lib/money";
import type { Dataset } from "./schema";

const label = z
  .string()
  .trim()
  .min(1)
  .max(50)
  .regex(/^[\p{L}\p{M} .&'-]+$/u);
const fields = {
  description: label,
  category: label,
  date: z.string().refine(isDate),
  kind: z.enum(["income", "expense", "refund"]),
  amount: z
    .string()
    .regex(/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/)
    .refine((v) => /[1-9]/.test(v)),
};
const entry = z.strictObject({
  id: z.uuid(),
  // Only the statement confirmation path can write this link.
  supersededBy: z.string().startsWith("statement/").max(160).optional(),
  ...fields,
  capture: z
    .strictObject({
      accountId: z.uuid(),
      alias: label,
      confirmedAt: z.iso.datetime(),
    })
    .optional(),
});
export const captureCommand = z.strictObject({
  type: z.literal("capture"),
  accountId: z.uuid(),
  verified: z.literal(true),
  ...fields,
});
export const journalLimit = 1000;
export const journalSchema = z.array(entry).max(journalLimit);
export type Journal = z.infer<typeof journalSchema>;
export const journalChanges = [
  z.strictObject({ type: z.literal("record"), id: z.uuid().optional(), ...fields }),
  z.strictObject({ type: z.literal("erase"), id: z.uuid() }),
  z.strictObject({ type: z.literal("renameCategory"), category: label, name: label }),
] as const;
export function editJournal(
  rows: Journal,
  change: z.infer<(typeof journalChanges)[number]>,
  newId: string,
) {
  if (change.type === "renameCategory") {
    if (!rows.some((r) => r.category === change.category)) return null;
    return rows.map((r) => (r.category === change.category ? { ...r, category: change.name } : r));
  }
  if (change.id && !rows.some((r) => r.id === change.id && !r.supersededBy)) return null;
  if (change.type === "erase") return rows.filter((r) => r.id !== change.id);
  if (!change.id && rows.length >= journalLimit) return null;
  const row = entry.parse({
    ...rows.find((r) => r.id === change.id),
    description: change.description,
    date: change.date,
    kind: change.kind,
    amount: change.amount,
    category: change.category,
    id: change.id ?? newId,
  });
  return change.id ? rows.map((r) => (r.id === change.id ? row : r)) : [...rows, row];
}

type SignedInput = { amount: string; kind: string; date: string };
export function journalMinor(r: SignedInput) {
  const [whole, fraction = ""] = r.amount.split(".");
  const minor = BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, "0"));
  return r.kind === "expense" ? -minor : minor;
}

// Use the same amount and posting window in both entry orders.
export function statementMatches(
  change: SignedInput,
  rows: { id: string; day: string; amount: { amount_minor: string } }[],
) {
  const minor = journalMinor(change).toString();
  return rows
    .filter(
      (r) =>
        /^statement\/(BANKA|BANKB|CARD)\//.test(r.id) &&
        r.amount.amount_minor === minor &&
        Math.abs(daysBetween(change.date, r.day)) <= (r.id.startsWith("statement/CARD/") ? 3 : 1),
    )
    .map((r) => r.id)
    .sort();
}

// A manual journal contributes cash flow, never a guessed bank balance.
export function withJournal(dataset: Dataset, rows: Journal): Dataset {
  if (!rows.length) return dataset;
  const id = "journal";
  const categories = new Map<string, Dataset["categories"][number]>();
  const transactions = rows.map((r): Dataset["transactions"][number] => {
    const group = r.kind === "income" ? "income" : "unclassified";
    const categoryId = id + "/" + group + "/" + r.category;
    categories.set(categoryId, { id: categoryId, name: r.category, group });
    return {
      id: r.id,
      accountId: id,
      categoryId,
      kind: r.kind,
      description: r.description,
      postedDate: r.date,
      status: "posted",
      amount: Money.fromMinor(journalMinor(r)),
      ...(r.supersededBy ? { supersededBy: r.supersededBy } : {}),
    };
  });
  return {
    ...dataset,
    sources: [
      ...dataset.sources,
      {
        id,
        name: "Manual entries",
        kind: "manual",
        connectionState: "manual_import",
        lastSyncedAt: null,
        freshnessKind: null,
      },
    ],
    accounts: [
      ...dataset.accounts,
      {
        id,
        sourceId: id,
        name: "Manual entries",
        institutionName: "Manual",
        maskedRef: "—",
        kind: "bank",
      },
    ],
    categories: [...dataset.categories, ...categories.values()],
    transactions: [...dataset.transactions, ...transactions],
  };
}

// Only accept one redacted synthetic alert. Never send the pasted text to the server.
export function parseAlert(input: string) {
  const match =
    /^INR (\d{1,8}(?:\.\d{1,2})?) (credited|debited) (?:at|by) ([A-Za-z .&'-]{1,50}) on (\d{4}-\d{2}-\d{2})$/i.exec(
      input.trim(),
    );
  if (
    !match ||
    !isDate(match[4]!) ||
    !/[1-9]/.test(match[1]!) ||
    !/^(0|[1-9]\d*)(\.\d{1,2})?$/.test(match[1]!) ||
    !/[A-Za-z]/.test(match[3]!) ||
    /\b(otp|pin|password|passcode|cvv|cvc|mpin|upin|upi|code|secret|login|verification|token|reversed|declined|failed|pending|refund|transfer)\b/i.test(
      input,
    )
  )
    return null;
  return {
    amount: match[1]!,
    kind: match[2]!.toLowerCase() === "credited" ? "income" : "expense",
    description: match[3]!.trim(),
    date: match[4]!,
  };
}
