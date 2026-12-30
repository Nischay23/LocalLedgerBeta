import { auditRecord, reminder, inverse } from "../jarvis/action-log";
import { details, register } from "../finance/register";
import { brokerRecord, brokerInput, checkBrokers, brokerChanges } from "../finance/broker";
import { replay } from "../finance/activity";
import { istDate } from "@/lib/dates";
import { z } from "zod";
import { cashInput, cashRecord, exact } from "../finance/cash-review";
import { isDate } from "@/lib/dates";
import { captureCommand, journalChanges, journalSchema, editJournal } from "../finance/journal";

export const types = ["health", "life", "vehicle", "travel"] as const;
export const policyId = z.enum(types);
export type PolicyId = z.infer<typeof policyId>;

// Closed synthetic corpus. Values are checked before any document leaves preview.
const fixtures: Record<PolicyId, string> = {
  health: "HEALTH|500000|3000|2026-12-20|2027-01-01|2027-01-01|Cosmetic procedures|Demo spouse",
  life: "LIFE|2500000|4500|2026-12-15|2026-12-15|2046-12-15|Excluded hazardous activities|Demo child",
  vehicle:
    "VEHICLE|650000|8900|2027-03-01|2027-03-01|2027-03-01|Normal wear and tear|Not specified",
  travel: "TRAVEL|200000|1200|2026-11-01|2026-11-30|2026-11-30|Competitive sports|Not specified",
};
const labels = [
  "Plan",
  "Cover INR",
  "Premium INR",
  "Premium due",
  "Renewal",
  "Maturity",
  "Exclusion",
  "Nominee",
];
export function example(id: PolicyId) {
  const parts = fixtures[id].split("|");
  return ["SYNTHETIC JARVIS POLICY V1", ...labels.map((label, i) => label + " = " + parts[i])].join(
    "\n",
  );
}
export function extract(text: string) {
  if (text.length > 2048 || /[^\x20-\x7E\r\n]/.test(text)) return null;
  const rows = text.replaceAll("\r\n", "\n").replace(/\n$/, "").split("\n");
  if (rows.shift() !== "SYNTHETIC JARVIS POLICY V1" || rows.length !== labels.length) return null;
  const values = labels.map((k, i) =>
    rows[i]!.startsWith(k + " = ") ? rows[i]!.slice(k.length + 3) : "",
  );
  const id = types.find((k) => fixtures[k] === values.join("|"));
  if (!id) return null;
  return {
    id,
    cover: Number(values[1]),
    premium: Number(values[2]),
    due: values[3]!,
    renewal: values[4]!,
    maturity: values[5]!,
    exclusion: values[6]!,
    nominee: values[7]!,
  };
}
export type Policy = NonNullable<ReturnType<typeof extract>>;
export const settingsSchema = z.strictObject({
  months: z.int().min(1).max(18),
  expenses: z.int().min(1000).max(500000),
  loanRate: z.int().min(0).max(30),
  extra: z.int().min(0).max(100000),
  sip: z.int().min(0).max(200000),
  returnRate: z.int().min(0).max(15),
  inflation: z.int().min(0).max(10),
  years: z.int().min(1).max(40),
  retirementYears: z.int().min(1).max(40),
  lifeTarget: z.int().min(0).max(50000000),
  healthTarget: z.int().min(0).max(10000000),
});
export type Settings = z.output<typeof settingsSchema>;
export const defaults: Settings = {
  months: 6,
  expenses: 35000,
  loanRate: 12,
  extra: 0,
  sip: 15000,
  returnRate: 8,
  inflation: 5,
  years: 25,
  retirementYears: 25,
  lifeTarget: 5000000,
  healthTarget: 1000000,
};
const claimAmount = z.int().min(1).max(5000000);
const record = z.strictObject({
  document: z
    .string()
    .max(2048)
    .refine((x) => !!extract(x)),
  paid: z.boolean(),
  claims: z
    .array(
      z.strictObject({ amount: claimAmount, status: z.enum(["filed", "settled", "declined"]) }),
    )
    .max(12),
});
export const goalTypes = [
  "emergency",
  "purchase",
  "family",
  "travel",
  "home",
  "retirement",
] as const;
export const goalInput = z.strictObject({
  category: z.enum(goalTypes),
  name: z
    .string()
    .trim()
    .max(40)
    .regex(/^\p{L}[\p{L}\p{M} '’-]*$/u)
    .optional(),
  target: z.int().min(1).max(999999999),
  allocated: z.int().min(0).max(999999999),
  monthly: z.int().min(0).max(999999999),
  due: z.string().refine(isDate),
});
const budgetName = z
  .string()
  .trim()
  .min(1)
  .max(50)
  .regex(/^[\p{L}\p{M} .&'-]+$/u);
export const categoryBudget = z.strictObject({
  category: budgetName,
  limit: z.int().min(1).max(999999999),
});
export const budgetKey = (name: string) => name.trim().toLowerCase();
export const planningSchema = z
  .strictObject({
    settings: settingsSchema,
    reminders: z.array(reminder).max(100).optional(),
    actionLog: z.array(auditRecord).max(100).optional(),
    inverse: inverse.optional(),
    statementEvents: z
      .array(
        z.strictObject({
          id: z.uuid(),
          action: z.enum(["void", "undo"]),
          at: z.iso.datetime(),
        }),
      )
      .max(256)
      .optional(),
    voidUndo: z
      .strictObject({
        id: z.uuid(),
        revision: z.int().positive(),
        imports: z.string().regex(/^[a-f0-9]{64}$/),
        links: z.array(z.tuple([z.uuid(), z.string().startsWith("statement/").max(160)])).max(100),
      })
      .optional(),
    budgets: z
      .array(categoryBudget)
      .max(100)
      .refine((items) => new Set(items.map((b) => budgetKey(b.category))).size === items.length)
      .optional(),
    policies: z.array(record).max(types.length),
    journal: journalSchema.optional(),
    register: register.optional(),
    brokers: z.array(brokerRecord).max(12).optional(),
    ownerSince: z.iso.datetime().optional(),
    cash: cashRecord.optional(),
    targets: z
      .array(goalInput.extend({ reviewed: z.iso.datetime() }))
      .max(goalTypes.length)
      .optional(),
  })
  .refine((b) => !checkBrokers(b.brokers ?? [], b.register ?? []))
  .refine(
    (b) => new Set(b.policies.map((p) => extract(p.document)!.id)).size === b.policies.length,
  );
export type Book = z.output<typeof planningSchema>;
export const emptyBook = (): Book => ({ settings: { ...defaults }, policies: [] });
export const previewSchema = z.strictObject({
  op: z.literal("policyPreview"),
  document: z.string().min(1).max(2048),
});
export const planningCommand = z.strictObject({
  op: z.literal("planning"),
  reviewedStatements: z.array(z.string().startsWith("statement/").max(160)).max(100).optional(),
  revision: z.int().nonnegative(),
  change: z.discriminatedUnion("type", [
    ...journalChanges,
    captureCommand,
    z.strictObject({ type: z.literal("startOwner"), verified: z.literal(true) }),
    z.strictObject({
      type: z.literal("broker"),
      verified: z.literal(true),
      report: brokerInput,
      replace: z.uuid().nullable(),
      removed: z.array(z.string().max(12)).max(200),
      separate: z.boolean(),
    }),
    z.strictObject({ type: z.literal("removeBroker"), id: z.uuid(), verified: z.literal(true) }),
    z.strictObject({
      type: z.literal("register"),
      verified: z.literal(true),
      id: z.uuid().optional(),
      details,
    }),
    z.strictObject({ type: z.literal("unregister"), id: z.uuid() }),
    z.strictObject({ type: z.literal("cash"), verified: z.literal(true), review: cashInput }),
    z.strictObject({
      type: z.literal("budget"),
      category: budgetName,
      limit: categoryBudget.shape.limit.nullable(),
    }),
    z.strictObject({ type: z.literal("goal"), goal: goalInput }),
    z.strictObject({ type: z.literal("removeGoal"), category: z.enum(goalTypes) }),
    z.strictObject({ type: z.literal("settings"), settings: settingsSchema }),
    z.strictObject({
      type: z.literal("verify"),
      verified: z.literal(true),
      document: z.string().max(2048),
      until: z.int(),
      proof: z.string().regex(/^[0-9a-f]{64}$/),
    }),
    z.strictObject({ type: z.literal("premium"), id: policyId, paid: z.boolean() }),
    z.strictObject({ type: z.literal("claim"), id: policyId, amount: claimAmount }),
    z.strictObject({
      type: z.literal("resolve"),
      id: policyId,
      index: z.int().min(0).max(11),
      status: z.enum(["settled", "declined"]),
    }),
    z.strictObject({ type: z.literal("remove"), id: policyId }),
  ]),
});
export type Change = z.output<typeof planningCommand>["change"];
export function changePlan(book: Book, change: Change) {
  const next = structuredClone(book);
  if (change.type === "startOwner") {
    if (book.ownerSince || JSON.stringify(book) !== JSON.stringify(emptyBook())) return null;
    next.ownerSince = new Date().toISOString();
  } else if (change.type === "broker") {
    const { report } = change,
      rows = next.brokers ?? [],
      confirmedAt = new Date().toISOString();
    const { prior, removed, repeated, shared } = brokerChanges(rows, report);
    if (
      repeated ||
      report.asOf > istDate(confirmedAt) ||
      (prior && prior.report.asOf > report.asOf) ||
      change.replace !== (prior?.id ?? null) ||
      JSON.stringify(change.removed) !== JSON.stringify(removed.map((p) => p.isin)) ||
      (!change.separate &&
        (shared.length || next.register?.some((r) => r.details.kind === "holding")))
    )
      return null;
    next.brokers = [
      ...rows.filter((b) => b !== prior),
      { id: prior?.id ?? crypto.randomUUID(), confirmedAt, report },
    ];
  } else if (change.type === "removeBroker") {
    if (!next.brokers?.some((b) => b.id === change.id)) return null;
    next.brokers = next.brokers.filter((b) => b.id !== change.id);
  } else if (change.type === "register" || change.type === "unregister") {
    const rows = next.register ?? [];
    const old = rows.find((r) => r.id === change.id);
    if (change.id && !old) return null;
    next.register = rows.filter((r) => r !== old);
    if (change.type === "register") {
      const d = change.details;
      if (
        old?.details.kind === "holding" &&
        old.details.activity &&
        (d.kind !== "holding" ||
          d.asset !== old.details.asset ||
          replay(d)?.id !== replay(old.details)?.id)
      )
        return null;
      if (
        old?.details.kind === "holding" &&
        old.details.schemeCode &&
        (d.kind !== "holding" ||
          d.schemeCode !== old.details.schemeCode ||
          d.asOf < old.details.asOf)
      )
        return null;
      const confirmedAt = new Date().toISOString();
      if ((old && old.details.kind !== d.kind) || ("asOf" in d && d.asOf > istDate(confirmedAt)))
        return null;
      next.register.push({ id: old?.id ?? crypto.randomUUID(), confirmedAt, details: d });
    }
    if (
      old?.details.kind === "bank" ||
      (change.type === "register" && change.details.kind === "bank")
    )
      delete next.cash;
  } else if (change.type === "capture") {
    const account = next.register?.find((r) => r.id === change.accountId);
    if (!account || (account.details.kind !== "bank" && account.details.kind !== "card"))
      return null;
    if (change.date > istDate(new Date().toISOString())) return null;
    const rows = next.journal ?? [];
    const normalized = (s: string) => s.toLowerCase().replace(/\s+/g, " ");
    if (
      rows.some(
        (r) =>
          r.date === change.date &&
          r.kind === change.kind &&
          normalized(r.description) === normalized(change.description) &&
          exact(r.amount).amountMinor === exact(change.amount).amountMinor &&
          (!r.capture || r.capture.accountId === account.id),
      )
    )
      return null;
    const journal = editJournal(rows, { ...change, type: "record" }, crypto.randomUUID());
    if (!journal) return null;
    journal[journal.length - 1]!.capture = {
      accountId: account.id,
      alias: account.details.name,
      confirmedAt: new Date().toISOString(),
    };
    next.journal = journal;
    delete next.cash;
  } else if (change.type === "budget") {
    const items = next.budgets ?? [];
    const key = budgetKey(change.category);
    const before = items.find((b) => budgetKey(b.category) === key);
    if ((before?.limit ?? null) === change.limit) return null;
    next.budgets = items.filter((b) => budgetKey(b.category) !== key);
    if (change.limit !== null)
      next.budgets.push({ category: before?.category ?? change.category, limit: change.limit });
  } else if (change.type === "cash") {
    next.cash = { ...change.review, confirmedAt: new Date().toISOString() };
  } else if (change.type === "goal" || change.type === "removeGoal") {
    const category = change.type === "goal" ? change.goal.category : change.category;
    next.targets = (next.targets ?? []).filter((g) => g.category !== category);
    if (change.type === "goal")
      next.targets.push({ ...change.goal, reviewed: new Date().toISOString() });
  } else if (
    change.type === "record" ||
    change.type === "erase" ||
    change.type === "renameCategory"
  ) {
    const journal = editJournal(next.journal ?? [], change, crypto.randomUUID());
    if (!journal) return null;
    next.journal = journal;
    if (change.type !== "renameCategory") delete next.cash;
  } else if (change.type === "settings") next.settings = change.settings;
  else if (change.type === "verify") {
    const policy = extract(change.document);
    if (!policy || !change.verified) return null;
    next.policies.push({ document: change.document, paid: policy.id === "travel", claims: [] });
  } else {
    const row = next.policies.find((p) => extract(p.document)!.id === change.id);
    if (!row) return null;
    if (change.type === "remove") next.policies = next.policies.filter((p) => p !== row);
    else if (change.type === "premium") row.paid = change.paid;
    else if (change.type === "claim") {
      if (
        change.amount > extract(row.document)!.cover ||
        row.claims.some((c) => c.status === "filed")
      )
        return null;
      row.claims.push({ status: "filed", amount: change.amount });
    } else {
      const claim = row.claims[change.index];
      if (claim?.status !== "filed") return null;
      claim.status = change.status;
    }
  }
  return planningSchema.safeParse(next).data ?? null;
}
