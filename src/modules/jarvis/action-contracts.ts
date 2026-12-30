import { z } from "zod";
import { journalChanges } from "../finance/journal";
import { categoryBudget, goalInput } from "../planning/contracts";
import { reminder } from "./action-log";

const draft = z.discriminatedUnion("type", [
  journalChanges[0]
    .omit({ id: true })
    .extend({ type: z.literal("expense"), kind: z.literal("expense") }),
  z.strictObject({
    type: z.literal("category"),
    id: z.uuid(),
    category: journalChanges[0].shape.category,
  }),
  categoryBudget.extend({ type: z.literal("budget") }),
  z.strictObject({ type: z.literal("goal"), goal: goalInput }),
  reminder.omit({ id: true }).extend({ type: z.literal("reminder") }),
  z.strictObject({ type: z.literal("undo"), id: z.uuid() }),
]);
export const assistantCommand = z.strictObject({
  op: z.literal("assistant"),
  revision: z.int().nonnegative(),
  draft,
  approval: z
    .strictObject({
      until: z.int().positive(),
      proof: z.string().regex(/^[0-9a-f]{64}$/),
      confirmed: z.literal(true),
    })
    .optional(),
});
export type Draft = z.output<typeof draft>;
export type Proposal = { before: string; after: string; until: number; proof: string };
