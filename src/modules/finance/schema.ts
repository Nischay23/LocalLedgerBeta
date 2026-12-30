import { z } from "zod";
import { isDate, isInstant, isMonth } from "@/lib/dates";
import { moneySchema } from "@/lib/money";
import { FRESHNESS_KINDS } from "./freshness";

/**
 * Typed shape of the synthetic financial dataset (docs/04-DATA-MODEL.md, reduced to what Phase 1
 * needs). Fixtures are written with money as paise strings and validated here; the parsed
 * output holds `Money` values. Nothing in this file talks to a database or a network.
 */
const id = z.string().min(1);
const instant = z.string().refine(isInstant, "must be an ISO instant with an offset");
const calendarDate = z.string().refine(isDate, "must be a YYYY-MM-DD calendar date");
const freshnessKind = z.enum(FRESHNESS_KINDS);

export const provenanceSchema = z.strictObject({
  sourceType: z.enum([
    "manual",
    "csv_import",
    "xlsx_import",
    "statement_pdf",
    "provider_api",
    "official_market_data",
    "calculated",
  ]),
  label: z.string().min(1),
});

export const ACCOUNT_KINDS = [
  "bank",
  "deposit",
  "mutual_fund",
  "staff_equity",
  "broker_holdings",
  "broker_cash",
  "credit_card",
  "loan",
] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

export const accountSchema = z.strictObject({
  id,
  name: z.string().min(1),
  kind: z.enum(ACCOUNT_KINDS),
  institutionName: z.string().min(1),
  /** Masked, synthetic reference. Never a real identifier. */
  maskedRef: z.string().min(1),
  sourceId: id,
  /** Credit limits are never assets and never available cash (doc 06). */
  creditLimit: moneySchema.optional(),
});

export const snapshotSchema = z
  .strictObject({
    id,
    accountId: id,
    kind: z.enum(["balance", "valuation", "outstanding"]),
    /** null = no usable value (for example, no dated price or FX rate yet). */
    value: moneySchema.nullable(),
    observedAt: instant,
    source: provenanceSchema,
    freshnessKind,
    basis: z.enum(["cas_reported", "nav_derived", "manual"]).optional(),
    missingInputs: z.array(z.string().min(1)).optional(),
  })
  .refine((s) => s.value !== null || (s.missingInputs?.length ?? 0) > 0, {
    message: "a snapshot without a value must list its missing inputs",
  });

export const sourceSchema = z.strictObject({
  id,
  name: z.string().min(1),
  kind: z.enum(["bank_statement", "card_statement", "cas", "manual", "broker_api"]),
  connectionState: z.enum(["manual_import", "connected", "disconnected", "unsupported"]),
  lastSyncedAt: instant.nullable(),
  freshnessKind: freshnessKind.nullable(),
  note: z.string().optional(),
});

export const cardStatementSchema = z.strictObject({
  accountId: id,
  statementDate: calendarDate,
  dueDate: calendarDate,
  totalDue: moneySchema,
  minimumDue: moneySchema,
  amountPaid: moneySchema,
  verifiedUnbilled: moneySchema.optional(),
  observedAt: instant,
  source: provenanceSchema,
});

export const obligationSchema = z.strictObject({
  id,
  name: z.string().min(1),
  kind: z.enum(["rent", "emi", "utility", "insurance", "subscription", "other"]),
  amount: moneySchema,
  dueDate: calendarDate,
  status: z.enum(["unpaid", "paid"]),
  essential: z.boolean(),
  confirmedAt: instant,
  source: provenanceSchema,
});

export const plannedContributionSchema = z.strictObject({
  id,
  name: z.string().min(1),
  kind: z.enum(["sip", "goal_transfer"]),
  amount: moneySchema,
  dueDate: calendarDate,
  status: z.enum(["unpaid", "paid"]),
  goalId: id.optional(),
  confirmedAt: instant,
  source: provenanceSchema,
});

export const categorySchema = z.strictObject({
  id,
  name: z.string().min(1),
  group: z.enum(["income", "essential", "discretionary", "unclassified"]),
});

export const TRANSACTION_KINDS = [
  "income",
  "expense",
  "refund",
  "transfer",
  "card_payment",
] as const;
export type TransactionKind = (typeof TRANSACTION_KINDS)[number];

export const transactionSchema = z
  .strictObject({
    id,
    accountId: id,
    postedDate: calendarDate,
    /** Signed from the account's point of view: money in is positive, money out is negative. */
    amount: moneySchema,
    description: z.string().min(1),
    kind: z.enum(TRANSACTION_KINDS),
    categoryId: id.nullable(),
    status: z.enum(["posted", "pending"]),
    /** Links the two legs of a transfer or card payment. */
    linkId: id.optional(),
    /** A pending item replaced by a posted one is never counted (no double counting). */
    supersededBy: id.optional(),
  })
  .refine(
    (t) => (["income", "expense", "refund"].includes(t.kind) ? t.categoryId !== null : true),
    {
      message: "income, expense and refund transactions need a category",
    },
  );

export const goalSchema = z.strictObject({
  id,
  name: z.string().min(1),
  category: z.enum(["emergency", "purchase", "family", "travel", "home", "retirement"]),
  targetAmount: moneySchema,
  targetDate: calendarDate.nullable(),
  allocated: moneySchema,
  monthlyContributionTarget: moneySchema,
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  lastReviewedAt: instant,
  source: provenanceSchema,
});

export const settingsSchema = z.strictObject({
  protectedBuffer: moneySchema,
  nextPaydayDate: calendarDate,
  settingsConfirmedAt: instant,
  upcomingWindowDays: z.number().int().min(1).max(90),
  cardDueSoonDays: z.number().int().min(1).max(30),
});

export const duplicateCandidateSchema = z.strictObject({
  id,
  accountId: id,
  month: z.string().refine(isMonth, "must be YYYY-MM"),
  summary: z.string().min(1),
});

const unique = (items: readonly { id: string }[]) =>
  new Set(items.map((i) => i.id)).size === items.length;

export const datasetSchema = z
  .strictObject({
    datasetId: id,
    /** Guard: every fixture announces itself as synthetic. */
    label: z.literal("SYNTHETIC DEMO DATA"),
    accounts: z.array(accountSchema),
    snapshots: z.array(snapshotSchema),
    sources: z.array(sourceSchema),
    cardStatements: z.array(cardStatementSchema),
    obligations: z.array(obligationSchema),
    plannedContributions: z.array(plannedContributionSchema),
    categories: z.array(categorySchema),
    transactions: z.array(transactionSchema),
    goals: z.array(goalSchema),
    settings: settingsSchema,
    unresolvedDuplicates: z.array(duplicateCandidateSchema),
  })
  .superRefine((d, ctx) => {
    const problem = (message: string) => ctx.addIssue({ code: "custom", message });
    for (const [name, list] of [
      ["accounts", d.accounts],
      ["snapshots", d.snapshots],
      ["sources", d.sources],
      ["obligations", d.obligations],
      ["plannedContributions", d.plannedContributions],
      ["categories", d.categories],
      ["transactions", d.transactions],
      ["goals", d.goals],
    ] as const) {
      if (!unique(list)) problem(`${name} contain duplicate ids`);
    }
    const accountIds = new Set(d.accounts.map((a) => a.id));
    const sourceIds = new Set(d.sources.map((s) => s.id));
    const categoryIds = new Set(d.categories.map((c) => c.id));
    const goalIds = new Set(d.goals.map((g) => g.id));
    const txIds = new Set(d.transactions.map((t) => t.id));
    for (const a of d.accounts)
      if (!sourceIds.has(a.sourceId)) problem(`account ${a.id} references unknown source`);
    for (const s of d.snapshots)
      if (!accountIds.has(s.accountId)) problem(`snapshot ${s.id} references unknown account`);
    for (const c of d.cardStatements)
      if (!accountIds.has(c.accountId)) problem(`card statement references unknown account`);
    for (const t of d.transactions) {
      if (!accountIds.has(t.accountId)) problem(`transaction ${t.id} references unknown account`);
      if (t.categoryId !== null && !categoryIds.has(t.categoryId))
        problem(`transaction ${t.id} references unknown category`);
      if (t.supersededBy !== undefined && !txIds.has(t.supersededBy))
        problem(`transaction ${t.id} is superseded by an unknown transaction`);
    }
    for (const p of d.plannedContributions)
      if (p.goalId !== undefined && !goalIds.has(p.goalId))
        problem(`contribution ${p.id} references unknown goal`);
    for (const u of d.unresolvedDuplicates)
      if (!accountIds.has(u.accountId))
        problem(`duplicate candidate ${u.id} references unknown account`);
  });

export type Dataset = z.output<typeof datasetSchema>;
export type RawDataset = z.input<typeof datasetSchema>;
export type Account = Dataset["accounts"][number];
export type Snapshot = Dataset["snapshots"][number];
export type DataSource = Dataset["sources"][number];
export type CardStatement = Dataset["cardStatements"][number];
export type Obligation = Dataset["obligations"][number];
export type PlannedContribution = Dataset["plannedContributions"][number];
export type Category = Dataset["categories"][number];
export type Transaction = Dataset["transactions"][number];
export type Goal = Dataset["goals"][number];
export type Settings = Dataset["settings"];

/** Parses and validates raw fixture data (money as paise strings) into a typed Dataset. */
export function loadDataset(raw: unknown): Dataset {
  return datasetSchema.parse(raw);
}
