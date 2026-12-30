import { parseAlert } from "./journal";
import type { Registration } from "./register";
import { exact } from "./cash-review";
export type Draft = NonNullable<ReturnType<typeof parseAlert>> & {
  line: number;
  accountId: string;
};
export const maxLines = 20;
// A whole, user-pasted transaction line only. Never put a masked account
// suffix, notification title or unparsed text into a draft or request.
function parsePasted(text: string) {
  const exactLine = parseAlert(text);
  if (exactLine) return exactLine;
  const match =
    /^(?:INR|Rs\.?|₹)\s*((?:[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d?(?:,\d{2})*,\d{3}|\d{1,8})(?:\.\d{1,2})?) (debited|credited)(?: (from|to) (?:A\/c|account) [x*]{2,12}\d{4})? (at|by) ([a-z][a-z .&'-]{0,49}) on (\d{2})[/-](\d{2})[/-](\d{4})\.?$/i.exec(
      text,
    );
  if (!match) return null;
  const [, amount, action, side, preposition, name, day, month, year] = match;
  const debit = action!.toLowerCase() === "debited";
  if (
    (side && side.toLowerCase() !== (debit ? "from" : "to")) ||
    preposition!.toLowerCase() !== (debit ? "at" : "by")
  )
    return null;
  return parseAlert(
    "INR " +
      amount!.replaceAll(",", "") +
      " " +
      action +
      " " +
      preposition +
      " " +
      name +
      " on " +
      year +
      "-" +
      month +
      "-" +
      day,
  );
}
export function extractMessages(input: string, accounts: Registration[], today: string) {
  const drafts: Draft[] = [];
  const skipped: number[] = [];
  const lines = input.split(/\r?\n/);
  if (input.length > 4000 || lines.length > maxLines) return { drafts, skipped, overflow: true };
  lines.forEach((line, index) => {
    if (!line.trim()) return;
    const match = /^(?:\[([A-Za-z -]{1,40})\] )?([^\r\n]{1,160})$/.exec(line.trim());
    const parsed = match && parsePasted(match[2]!);
    if (
      !parsed ||
      parsed.date > today ||
      /\b(?:otp|pin|password|cvv|passcode|mpin|secret|code|token)\b/i.test(line)
    ) {
      skipped.push(index + 1);
      return;
    }
    const found = accounts.filter(
      (r) =>
        (r.details.kind === "bank" || r.details.kind === "card") &&
        r.details.name.toLowerCase() === match[1]?.toLowerCase(),
    );
    drafts.push({ ...parsed, line: index + 1, accountId: found.length === 1 ? found[0]!.id : "" });
  });
  return { drafts, skipped, overflow: false };
}
export function possibleMatch(
  row: Draft,
  ledger: { day: string; amount: { amount_minor: string } }[],
) {
  const amount = exact(row.amount).amountMinor * (row.kind === "expense" ? -1n : 1n);
  return ledger.some((t) => t.day === row.date && t.amount.amount_minor === String(amount));
}
