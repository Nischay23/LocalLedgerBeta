import { daysBetween } from "@/lib/dates";
import { journalMinor, type Journal } from "@/modules/finance/journal";
import { InvalidStatement, type Batch } from "./statement";
import { mapping } from "./unify";

// Only offer candidates. Equal amounts (even on the same day) are not proof.
export function matchJournal(
  batch: Batch,
  journal: Journal,
  decisions: Record<string, string> = {},
) {
  const links = new Map<string, string>();
  const pending = new Set(Object.keys(decisions));
  const rows = journal
    .filter((r) => !r.supersededBy)
    .map((r) => ({ ...r, minor: journalMinor(r).toString() }));
  const invalid = () => new InvalidStatement("Journal matches changed. Preview the file again.");
  let review;
  for (const row of batch.entries) {
    if (batch.source === "BROKERCSV" || row.duplicateOf) continue;
    const candidates = rows.filter(
      (r) =>
        !links.has(r.id) &&
        row.minor === r.minor &&
        Math.abs(daysBetween(r.date, row.date)) <= (batch.source === "CARD" ? 3 : 1),
    );
    if (!candidates.length) continue;
    const choice = decisions[row.position];
    if (!choice) {
      review = {
        position: row.position,
        date: row.date,
        label: row.displayLabel ?? row.label,
        minor: row.minor,
        candidates: candidates.map(({ id, description, category, date, capture }) => ({
          id,
          description,
          category,
          date,
          alias: capture?.alias,
        })),
      };
      break;
    }
    pending.delete(String(row.position));
    if (choice !== "distinct") {
      if (!candidates.some((r) => r.id === choice)) throw invalid();
      links.set(choice, mapping(batch).id + "/" + row.key);
    }
    row.reviewed = true;
    row.journalDecision = choice === "distinct" ? "distinct" : "linked";
  }
  if (pending.size) throw invalid();
  return { review, links };
}
