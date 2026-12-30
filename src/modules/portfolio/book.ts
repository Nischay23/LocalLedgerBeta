import { z } from "zod";
import { isDate } from "@/lib/dates";
import { DEMO_NOW } from "@/lib/demo/config";

export const instruments = {
  a_fund: ["Demo Index Fund", "Mutual fund"],
  a_fd: ["Demo Fixed Deposit", "Fixed deposit"],
  a_staff_shares: ["Staff share example", "STAFF_SHARES"],
  INEQ: ["Demo River Industries", "Indian equity"],
  ETF: ["Demo Market 50", "ETF"],
  GOLD: ["Demo gold · grams", "Gold"],
  BOND: ["Demo Infrastructure Note", "Bond"],
} as const;
export const researchCards = {
  INEQ: {
    title: "Demo River Industries",
    source: "Synthetic annual filing · R1",
    excerpt:
      "FY 2025–26 · Industrial components account for 82% of sales. Two customers account for 46% of sales.",
    note: "A single industrial segment drives revenue. Review customer concentration and cyclicality.",
  },
  ETF: {
    title: "Demo Market 50",
    source: "Synthetic factsheet · M1",
    excerpt:
      "November 2026 · The fund tracks the fictional Market 50 basket. The largest ten positions represent 54% of assets.",
    note: "Tracks a broad fictional index. Compare tracking error, expenses and overlap with existing funds.",
  },
  IPO: {
    title: "Demo Aurora · proposed IPO",
    source: "Synthetic draft prospectus · A1",
    excerpt:
      "Use of proceeds · Proposed new capacity would use 60% of net proceeds. The draft contains no final offer price or listing date.",
    note: "Proposed expansion depends on issue proceeds. Pricing and listing dates are unconfirmed. Review dilution and listing risk.",
  },
} as const;
export const symbols = Object.keys(instruments) as (keyof typeof instruments)[];
export const watchKeys = Object.keys(researchCards) as (keyof typeof researchCards)[];
export const today = DEMO_NOW.slice(0, 10);
const date = z.string().refine((x) => isDate(x) && x >= "2000-01-01" && x <= today);
const canonical = (s: string) => (s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s);
const amount = z
  .string()
  .regex(/^(0|[1-9]\d{0,7})(\.\d{1,2})?$/)
  .transform(canonical);
const positive = amount.refine((x) => minor(x) > 0n);
const price = z
  .string()
  .regex(/^(0|[1-9]\d{0,7})(\.\d{1,6})?$/)
  .transform(canonical)
  .refine((x) => minor(x, 6) > 0n);
const units = z
  .string()
  .regex(/^(0|[1-9]\d{0,5})(\.\d{1,6})?$/)
  .transform(canonical)
  .refine((x) => minor(x, 6) > 0n);
const base = { symbol: z.enum(symbols), date };
export function supported(symbol: keyof typeof instruments, kind: string) {
  if (kind === "sip") return symbol === "a_fund" || symbol === "ETF";
  if (["split", "bonus"].includes(kind))
    return ["INEQ", "ETF", "a_staff_shares", "a_fund"].includes(symbol);
  if (kind === "dividend") return !["GOLD", "a_fd", "BOND"].includes(symbol);
  return true;
}
export const eventSchema = z
  .discriminatedUnion("kind", [
    z.strictObject({
      ...base,
      kind: z.enum(["buy", "sell", "sip"]),
      units,
      amount: positive,
      fee: amount,
    }),
    z.strictObject({ ...base, kind: z.enum(["dividend", "fee"]), amount: positive }),
    z.strictObject({ ...base, kind: z.enum(["split", "bonus"]), multiple: z.int().min(2).max(10) }),
    z.strictObject({
      ...base,
      kind: z.literal("price"),
      amount: price,
      fx: price.optional(),
    }),
  ])
  .refine((e) => e.kind !== "price" || (e.symbol === "a_staff_shares") === !!e.fx)
  // Cross-field refinements may run after a non-fatal decimal format issue.
  .refine(
    (e) =>
      e.kind !== "sell" ||
      (amount.safeParse(e.fee).success &&
        amount.safeParse(e.amount).success &&
        minor(e.fee) < minor(e.amount)),
  )
  .refine((e) => supported(e.symbol, e.kind))
  .refine(
    (e) =>
      !("units" in e) ||
      !["INEQ", "ETF", "BOND"].includes(e.symbol) ||
      (units.safeParse(e.units).success && minor(e.units, 6) % 1000000n === 0n),
  );
export const bookSchema = z.strictObject({
  brokerCsv: z
    .strictObject({
      id: z.literal("INEDEMO00001"),
      account: z.literal("DEMO-D"),
      asOf: date,
      checked: z.int(),
      units: z.int().positive().max(999999),
      average: price,
    })
    .optional(),
  amfi: z.strictObject({ id: z.literal("990001"), asOf: date, checked: z.int(), price }).optional(),
  events: z.array(eventSchema).max(200),
  watch: z.array(z.enum(watchKeys)).max(watchKeys.length),
});
export type Book = z.output<typeof bookSchema>;
export type Entry = z.output<typeof eventSchema>;
export type SymbolId = Entry["symbol"];
export const editSchema = z.strictObject({
  op: z.literal("portfolio"),
  revision: z.int().nonnegative(),
  change: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("record"), event: eventSchema }),
    z.strictObject({ type: z.literal("watch"), key: z.enum(watchKeys) }),
    z.strictObject({ type: z.literal("undo") }),
  ]),
});
export function minor(value: string, digits = 2) {
  const [a, b = ""] = value.split(".");
  return BigInt(a + b.padEnd(digits, "0"));
}
export function edit(book: Book, change: z.output<typeof editSchema>["change"]) {
  if (change.type === "watch")
    return {
      ...book,
      watch: book.watch.includes(change.key)
        ? book.watch.filter((x) => x !== change.key)
        : [...book.watch, change.key],
    };
  if (change.type === "undo") {
    if (!book.events.length) throw Error();
    return { ...book, events: book.events.slice(0, -1) };
  }
  if (book.events.some((e) => JSON.stringify(e) === JSON.stringify(change.event))) throw Error();
  return bookSchema.parse({ ...book, events: [...book.events, change.event] });
}
