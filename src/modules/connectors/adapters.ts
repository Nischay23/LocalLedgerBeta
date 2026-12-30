import { z } from "zod";
import type { Provider } from "./contracts";

const holding = z.strictObject({
  isin: z.literal("INEDEMO00001"),
  trading_symbol: z.literal("DEMO"),
  quantity: z.int().positive(),
  average_price: z
    .number()
    .positive()
    .max(100000000)
    .refine((v) => /^\d+(\.\d{1,4})?$/.test(String(v))),
  pledge_quantity: z.int().nonnegative(),
  t1_quantity: z.int().nonnegative(),
});
const envelope = z.strictObject({
  status: z.literal("SUCCESS"),
  payload: z.strictObject({ holdings: z.array(holding).max(100) }),
});
const header =
  "Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date";
const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
export const snapshotSchema = z.strictObject({
  asOf: z.iso.date(),
  rows: z
    .array(
      z.strictObject({
        id: z.enum(["INEDEMO00001", "990001", "990002"]),
        units: z.int().positive().nullable(),
        rupees: z
          .string()
          .regex(/^\d{1,9}(\.\d{1,4})?$/)
          .refine((s) => /[1-9]/.test(s)),
      }),
    )
    .max(100),
});
export type Snapshot = z.output<typeof snapshotSchema>;
export function parseHoldings(input: unknown, asOf: string): Snapshot {
  const seen = new Set<string>();
  const rows = envelope.parse(input).payload.holdings.map((h) => {
    if (seen.has(h.isin) || h.pledge_quantity > h.quantity) throw Error("Invalid holding");
    seen.add(h.isin);
    // Neither pledged nor pending quantities are extra units to add to the total.
    return { id: h.isin, units: h.quantity, rupees: String(h.average_price) };
  });
  return snapshotSchema.parse({ asOf, rows });
}
export function parseNav(input: string): Snapshot {
  if (input.length > 16384) throw Error("Invalid size");
  const [first, ...lines] = input.trimEnd().split(/\r?\n/);
  if (first !== header || !lines.length || lines.length > 100) throw Error("Invalid file");
  const dates = new Set<string>(),
    seen = new Set<string>();
  const rows = lines
    .map((line) => {
      const [id, , , name, price, date] = z
        .tuple([
          z.enum(["990001", "990002"]),
          z.literal("-"),
          z.literal("-"),
          z.literal("Demo Fund"),
          z.string(),
          z.string().regex(/^\d\d-[A-Z][a-z]{2}-\d{4}$/),
        ])
        .parse(line.split(";"));
      const [day, month, year] = date.split("-");
      dates.add([year, String(months.indexOf(month!) + 1).padStart(2, "0"), day].join("-"));
      if (seen.has(id) || !name) throw Error("Duplicate NAV");
      seen.add(id);
      return { id, units: null, rupees: price };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
  if (dates.size !== 1) throw Error("Mixed dates");
  return snapshotSchema.parse({ asOf: [...dates][0], rows });
}
export type Reader = (credential: string | null) => Snapshot;
export const fixtures: Readonly<Record<Provider, Reader>> = {
  brokerCsv: (credential) => {
    if (!credential?.startsWith("sandbox_")) throw Error("Missing sandbox grant");
    return parseHoldings(
      {
        status: "SUCCESS",
        payload: {
          holdings: [
            {
              isin: "INEDEMO00001",
              trading_symbol: "DEMO",
              quantity: 10,
              average_price: 123.45,
              pledge_quantity: 2,
              t1_quantity: 1,
            },
          ],
        },
      },
      "2026-12-02",
    );
  },
  amfi: () => parseNav(header + "\n990001;-;-;Demo Fund;123.4567;02-Dec-2026"),
};
