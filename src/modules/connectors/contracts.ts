import { z } from "zod";

export const registry = {
  brokerCsv: {
    label: "BrokerCSV",
    scope: "holdings:read",
    purpose: "Preview synthetic demat holdings",
  },
  amfi: { label: "AMFI", scope: "nav:read", purpose: "Preview synthetic fund prices" },
} as const;
export const providers = ["brokerCsv", "amfi"] as const;
export const provider = z.enum(providers);
export type Provider = z.output<typeof provider>;
export const legacyTerms = "sandbox-daily-7d-v1";
export const terms = "sandbox-worker-7d-v2";
export const interval = z.union([z.literal(1), z.literal(6), z.literal(24)]);
export const connectorCommand = z.strictObject({
  op: z.literal("connector"),
  revision: z.int().nonnegative(),
  provider,
  action: z.union([
    z.strictObject({
      kind: z.enum(["grant", "renew"]),
      hours: interval.optional(),
      terms: z.literal(terms),
      scope: z.enum(["holdings:read", "nav:read"]),
      consent: z.literal(true),
    }),
    z.strictObject({
      kind: z.enum(["map", "unmap"]),
      portfolioRevision: z.int().nonnegative(),
      target: z.enum(["INEQ", "a_fund"]),
    }),
    z.strictObject({ kind: z.enum(["sync", "revoke"]) }),
  ]),
});
export type Command = z.output<typeof connectorCommand>;
