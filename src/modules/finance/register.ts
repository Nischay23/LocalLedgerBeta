import { z } from "zod";
import { isDate, istDate } from "@/lib/dates";
import { DEMO_FRESHNESS_POLICY } from "@/lib/demo/config";
import { amount, exact } from "./cash-review";
import { evaluateFreshness } from "./freshness";
import { navValue } from "./nav";
import { replay } from "./activity";
import type { Dataset } from "./schema";

export const assets = [
  "BrokerCSV holdings",
  "Mutual fund",
  "STAFF_SHARES",
  "Stock",
  "ETF",
  "Fixed deposit",
  "Gold",
] as const;
const name = z
  .string()
  .trim()
  .regex(/^[A-Za-z]+(?:[ -][A-Za-z]+)*$/)
  .max(40);
const date = z.string().refine(isDate);
export const details = z
  .discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("bank"),
      name,
      provider: z.enum(["BANKA", "BANKB", "Other"]),
    }),
    z.strictObject({
      kind: z.literal("loan"),
      name,
      asOf: date,
      due: date,
      outstanding: amount.refine((v) => exact(v).amountMinor > 0n),
      emi: amount.refine((v) => exact(v).amountMinor > 0n),
    }),
    z.strictObject({
      kind: z.literal("card"),
      name,
      provider: z.enum(["CARD", "Other"]),
      asOf: date,
      statement: date,
      due: date,
      billed: amount,
      minimum: amount,
      paid: amount,
      unbilled: amount,
    }),
    z.strictObject({
      kind: z.literal("holding"),
      name,
      asset: z.enum(assets),
      asOf: date,
      value: amount.nullable(),
      schemeCode: z
        .string()
        .regex(/^[1-9]\d{5}$/)
        .optional(),
      fundUnits: z.string().max(16).optional(),
      nav: z.string().max(16).optional(),
      activity: z.string().min(1).max(8192).optional(),
    }),
    z.strictObject({
      kind: z.literal("policy"),
      name,
      asOf: date,
      premium: amount,
      cover: amount.optional(),
      coverTarget: amount.refine((v) => exact(v).amountMinor > 0n).optional(),
      renewal: date.optional(),
      nominee: name.optional(),
      due: date,
      status: z.enum(["paid", "unpaid"]),
    }),
  ])
  .refine((d) => d.kind !== "holding" || d.activity === undefined || !!replay(d))
  .refine((d) => {
    if (d.kind !== "holding" || [d.schemeCode, d.fundUnits, d.nav].every((v) => v === undefined))
      return true;
    return (
      d.asset === "Mutual fund" &&
      !!d.schemeCode &&
      !!d.fundUnits &&
      !!d.nav &&
      d.value !== null &&
      navValue(d.fundUnits, d.nav) === d.value
    );
  })
  .refine(
    (d) =>
      d.kind !== "card" ||
      (d.statement <= d.asOf &&
        d.due >= d.statement &&
        [d.minimum, d.paid].every((v) => exact(v).amountMinor <= exact(d.billed).amountMinor)),
  );
export const registration = z.strictObject({
  id: z.uuid(),
  confirmedAt: z.iso.datetime(),
  details,
});
export type Details = z.output<typeof details>;
export type Registration = z.output<typeof registration>;
export const register = z
  .array(registration)
  .max(64)
  .refine((rows) => {
    const keys = rows.map(({ details: d }) => d.kind + "/" + d.name.toLowerCase());
    const histories = rows.flatMap(({ details: d }) =>
      d.kind === "holding" && d.activity ? [replay(d)?.id] : [],
    );
    if (
      new Set(histories).size !== histories.length ||
      (histories.length &&
        rows.some(({ details: d }) => d.kind === "holding" && d.asset === "BrokerCSV holdings"))
    )
      return false;
    const codes = rows.flatMap(({ details: d }) =>
      d.kind === "holding" && d.schemeCode ? [d.schemeCode] : [],
    );
    return (
      new Set(codes).size === codes.length &&
      new Set(keys).size === keys.length &&
      rows.filter((r) => r.details.kind === "bank").length <= 20
    );
  });

export function projectRegister<T extends Dataset>(seed: T, rows: Registration[], now: string) {
  const data = {
    ...seed,
    accounts: [...seed.accounts],
    sources: [...seed.sources],
    snapshots: [...seed.snapshots],
    cardStatements: [...seed.cardStatements],
    obligations: [...seed.obligations],
  };
  const records = rows.map((row) => {
    const d = row.details;
    const id = "manual/" + row.id;
    const source = {
      sourceType: "manual" as const,
      label: "Owner review · " + istDate(row.confirmedAt),
    };
    const observedAt = d.kind === "bank" ? null : d.asOf + "T00:00:00+05:30";
    const freshnessKind =
      d.kind === "loan"
        ? "loan_balance"
        : d.kind === "bank"
          ? "bank_balance"
          : d.kind === "card"
            ? "card_ledger"
            : d.kind === "policy"
              ? "schedule"
              : "market_price";
    const freshness = evaluateFreshness(
      observedAt,
      freshnessKind,
      DEMO_FRESHNESS_POLICY,
      now,
    ).status;
    // A statement cannot prove which same-provider manual account it covers.
    // Suppress possible overlaps until the owner reconciles them.
    if (
      "provider" in d &&
      d.provider !== "Other" &&
      seed.accounts.some((a) => a.id.startsWith("statement/" + d.provider + "/"))
    )
      return { ...row, overlap: true, status: "Excluded · statement takes precedence" };
    if (d.kind === "policy") {
      data.obligations.push({
        id,
        name: d.name,
        kind: "insurance",
        amount: exact(d.premium),
        dueDate: d.due,
        status: d.status,
        essential: true,
        confirmedAt: observedAt!,
        source,
      });
    } else {
      const kind =
        d.kind === "loan"
          ? "loan"
          : d.kind === "bank"
            ? "bank"
            : d.kind === "card"
              ? "credit_card"
              : d.asset === "Fixed deposit"
                ? "deposit"
                : d.asset === "Mutual fund"
                  ? "mutual_fund"
                  : d.asset === "STAFF_SHARES"
                    ? "staff_equity"
                    : "broker_holdings";
      data.accounts.push({
        id,
        sourceId: id,
        kind,
        name: d.name,
        maskedRef: "—",
        institutionName: d.kind === "holding" ? d.asset : d.kind === "loan" ? "Manual" : d.provider,
      });
      data.sources.push({
        id,
        name: d.name,
        kind: "manual",
        connectionState: "manual_import",
        lastSyncedAt: observedAt,
        freshnessKind,
      });
      if (d.kind === "loan") {
        data.snapshots.push({
          id,
          accountId: id,
          kind: "outstanding",
          value: exact(d.outstanding),
          observedAt: observedAt!,
          source,
          freshnessKind,
        });
        data.obligations.push({
          id,
          name: d.name + " EMI",
          kind: "emi",
          amount: exact(d.emi),
          dueDate: d.due,
          status: "unpaid",
          essential: true,
          confirmedAt: observedAt!,
          source,
        });
      }
      if (d.kind === "card")
        data.cardStatements.push({
          accountId: id,
          statementDate: d.statement,
          dueDate: d.due,
          observedAt: observedAt!,
          totalDue: exact(d.billed),
          amountPaid: exact(d.paid),
          minimumDue: exact(d.minimum),
          verifiedUnbilled: exact(d.unbilled),
          source,
        });
      if (d.kind === "holding")
        data.snapshots.push({
          id,
          accountId: id,
          kind: "valuation",
          observedAt: observedAt!,
          source: {
            ...source,
            label:
              d.asset +
              " · " +
              (d.activity ? replay(d)!.source + " mapped · " : "") +
              (d.schemeCode ? "Owner-entered NAV " + d.schemeCode + " · " + d.asOf + " · " : "") +
              source.label,
          },
          value: d.value === null ? null : exact(d.value),
          freshnessKind,
          basis: "manual",
          ...(d.value === null ? { missingInputs: ["Dated valuation"] } : {}),
        });
    }
    return {
      ...row,
      overlap: false,
      status:
        d.kind === "bank"
          ? "Review in cash settings"
          : d.kind === "holding" && d.value === null
            ? "Unpriced · excluded"
            : freshness,
    };
  });
  return { data, records };
}
