import { z } from "zod";
import { replay } from "../finance/activity";
import type { Registration } from "../finance/register";

const count = z.int().nonnegative().max(999999999);
const decimal = z
  .number()
  .nonnegative()
  .max(999999999)
  .refine((n) => /^\d+(\.\d{1,6})?$/.test(String(n)));
const holding = z.strictObject({
  isin: z.string().regex(/^IN[A-Z0-9]{9}\d$/),
  trading_symbol: z.string().regex(/^[A-Z0-9&.-]{1,40}$/),
  quantity: count,
  average_price: decimal,
  pledge_quantity: decimal,
  demat_locked_quantity: decimal,
  brokerCsv_locked_quantity: decimal,
  repledge_quantity: decimal,
  t1_quantity: decimal,
  demat_free_quantity: decimal,
  corporate_action_additional_quantity: count,
  active_demat_transfer_quantity: count,
});
const result = z.strictObject({
  status: z.literal("SUCCESS"),
  payload: z.strictObject({ holdings: z.array(holding).max(500) }),
});

// Comparison only. A demat quantity cannot establish the date or price for a new mark.
export function compareDemat(input: unknown, records: Registration[]) {
  const parsed = result.safeParse(input);
  if (!parsed.success) throw Error("Unsupported holdings response.");
  const known = new Map<string, string>();
  for (const { details: d } of records) {
    if (d.kind !== "holding" || d.asset === "Mutual fund") continue;
    const a = replay(d);
    if (a && a.closing !== "0") known.set(a.id, a.closing);
  }
  const seen = new Set<string>();
  const rows = parsed.data.payload.holdings.map((h) => {
    if (seen.has(h.isin) || h.pledge_quantity > h.quantity || h.demat_free_quantity > h.quantity)
      throw Error("Review holding quantities.");
    seen.add(h.isin);
    const expected = known.get(h.isin);
    known.delete(h.isin);
    const unsettled = !!(
      h.t1_quantity ||
      h.corporate_action_additional_quantity ||
      h.active_demat_transfer_quantity
    );
    const status = !expected
      ? "unmapped"
      : h.quantity !== Number(expected)
        ? "quantity mismatch"
        : unsettled
          ? "review pending movement"
          : "quantity matches";
    return { id: h.isin, units: String(h.quantity), expected: expected ?? null, status };
  });
  return [
    ...rows,
    ...Array.from(known, ([id, expected]) => ({
      id,
      expected,
      units: null,
      status: "absent from response",
    })),
  ];
}
