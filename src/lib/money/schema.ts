import { z } from "zod";
import { CURRENCIES } from "./currency";
import { Money, MINOR_STRING_PATTERN } from "./money";

/** Validates the wire shape only (strict: no extra keys, amount is a string). */
export const moneyJsonSchema = z.strictObject({
  amount_minor: z
    .string()
    .regex(MINOR_STRING_PATTERN, "amount_minor must be a canonical integer string"),
  currency: z.enum(CURRENCIES),
});

/** Validates and converts {"amount_minor","currency"} into a Money value. */
export const moneySchema = moneyJsonSchema.transform((value, ctx) => {
  try {
    return Money.fromJSON(value);
  } catch (error) {
    ctx.addIssue({
      code: "custom",
      message: error instanceof Error ? error.message : "Invalid money",
    });
    return z.NEVER;
  }
});
