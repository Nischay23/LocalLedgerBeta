import { z } from "zod";
import { isDate } from "@/lib/dates";
import { journalChanges } from "../finance/journal";
const label = journalChanges[0].shape.category;
export const reminder = z.strictObject({ id: z.uuid(), label, due: z.string().refine(isDate) });
const kind = z.enum(["expense", "category", "budget", "goal", "reminder", "undo"]);
export const auditRecord = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  kind,
  at: z.iso.datetime(),
});
// One inverse for the latest approved operation. A later edit invalidates it.
export const inverse = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("expense"), id: z.uuid() }),
  z.strictObject({ type: z.literal("category"), id: z.uuid(), category: label }),
  z.strictObject({
    type: z.literal("budget"),
    category: label,
    limit: z.int().positive().nullable(),
  }),
  z.strictObject({ type: z.literal("goal"), category: label }),
  z.strictObject({ type: z.literal("reminder"), id: z.uuid() }),
]);
