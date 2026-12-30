import { z } from "zod";
import { isDate } from "@/lib/dates";
import { Money } from "@/lib/money";
import { amount, exact } from "./cash-review";
import { navValue } from "./nav";
import { replay } from "./activity";
import type { Registration } from "./register";
import type { Dataset } from "./schema";

export const brokerNames = ["BrokerCSV", "Zerodha", "Upstox", "Angel One", "Other"] as const;
const decimal = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,8})(?:\.\d{1,6})?$/)
  .refine((s) => /[1-9]/.test(s));
// Indian ISIN, including the ISO check digit. A valid identifier is not proof of ownership.
export function validIsin(s: string) {
  if (!/^IN[A-Z0-9]{9}\d$/.test(s)) return false;
  const digits = s.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let sum = 0;
  for (let i = digits.length - 1; i >= 0; i--) {
    const x = Number(digits[i]) * ((digits.length - i) % 2 ? 1 : 2);
    sum += x > 9 ? x - 9 : x;
  }
  return sum % 10 === 0;
}
const label = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9 .&'()\/-]{0,59}$/)
  .refine(
    (s) => /[a-z]/i.test(s) && !/\d{6}|\b(?:otp|pin|cvv|password|passcode|token|secret)\b/i.test(s),
  );
export const security = z
  .strictObject({
    isin: z.string().refine(validIsin),
    name: label,
    units: z.string().regex(/^[1-9]\d{0,8}$/),
    price: decimal.optional(),
    value: amount.refine((s) => /[1-9]/.test(s)),
  })
  .refine((p) => !p.price || navValue(p.units, p.price) === p.value);
export const brokerInput = z
  .strictObject({
    provider: z.enum(brokerNames),
    alias: z
      .string()
      .regex(/^[A-Za-z][A-Za-z -]{0,27}$/)
      .refine((s) => s === s.trim() && !/[- ]{2}/.test(s)),
    asOf: z
      .string()
      .refine(isDate)
      .refine((d) => d >= "2000-01-01"),
    positions: z.array(security).min(1).max(200),
  })
  .refine((r) => new Set(r.positions.map((p) => p.isin)).size === r.positions.length);
export const brokerRecord = z.strictObject({
  id: z.uuid(),
  confirmedAt: z.iso.datetime(),
  report: brokerInput,
});
export type BrokerInput = z.infer<typeof brokerInput>;
export type BrokerRecord = z.infer<typeof brokerRecord>;
export const brokerKey = (r: BrokerInput) => r.provider + "/" + r.alias.toLowerCase();
export const brokerSum = (r: BrokerInput) => Money.sum(r.positions.map((p) => exact(p.value)));
const signature = (r: BrokerInput) =>
  r.positions
    .map((p) => p.isin + "/" + p.units + "/" + exact(p.value).amountMinor)
    .sort()
    .join("|");
export function checkBrokers(records: BrokerRecord[], manual: Registration[]) {
  if (!records.length) return "";
  if (records.length > 12 || records.reduce((sum, r) => sum + r.report.positions.length, 0) > 500)
    return "Keep up to 12 accounts and 500 positions.";
  const keys = new Set<string>(),
    seen = new Set<string>(),
    ids = new Set<string>();
  for (const { report } of records) {
    const k = brokerKey(report),
      stamp = signature(report);
    if (keys.has(k) || seen.has(stamp))
      return "This account or identical set of holdings is already included.";
    seen.add(stamp);
    keys.add(k);
    for (const p of report.positions) ids.add(p.isin);
  }
  for (const { details: d } of manual) {
    if (d.kind !== "holding") continue;
    if (d.asset === "BrokerCSV holdings" && records.some((b) => b.report.provider === "BrokerCSV"))
      return "Resolve the manual BrokerCSV total before importing its positions.";
    if (d.activity && ids.has(replay(d)?.id ?? ""))
      return "An ISIN already has a mapped activity history. Keep one source for it.";
  }
  return "";
}
export function brokerChanges(records: BrokerRecord[], incoming: BrokerInput) {
  const prior = records.find((b) => brokerKey(b.report) === brokerKey(incoming));
  const current = new Set(incoming.positions.map((p) => p.isin));
  const removed = prior?.report.positions.filter((p) => !current.has(p.isin)) ?? [];
  const shared = new Set(
    records.filter((r) => r !== prior).flatMap((r) => r.report.positions.map((p) => p.isin)),
  );
  return {
    prior,
    removed,
    shared: incoming.positions.filter((p) => shared.has(p.isin)),
    repeated:
      !!prior &&
      prior.report.asOf === incoming.asOf &&
      signature(prior.report) === signature(incoming) &&
      incoming.positions.every((p) =>
        prior.report.positions.some(
          (q) => q.isin === p.isin && p.name === q.name && p.price === q.price,
        ),
      ),
  };
}
// Project one valuation per broker. This keeps the demat position out of both
// cash flow and the available-to-spend pool, regardless of instrument count.
export function projectBrokers<T extends Dataset>(data: T, records: BrokerRecord[]) {
  for (const { id, report: r } of records) {
    const key = "broker/" + id,
      name = r.provider + " · " + r.alias,
      observedAt = r.asOf + "T00:00:00+05:30";
    data.accounts.push({
      id: key,
      name,
      institutionName: r.provider,
      kind: "broker_holdings",
      sourceId: key,
      maskedRef: "—",
    });
    data.sources.push({
      id: key,
      name,
      kind: "manual",
      connectionState: "manual_import",
      lastSyncedAt: observedAt,
      freshnessKind: "market_price",
    });
    data.snapshots.push({
      id: key,
      accountId: key,
      kind: "valuation",
      value: brokerSum(r),
      observedAt,
      freshnessKind: "market_price",
      source: { sourceType: "csv_import", label: name + " · holdings CSV · " + r.asOf },
    });
  }
}
