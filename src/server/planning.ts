import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  extract,
  planningSchema,
  emptyBook,
  policyId,
  planningCommand,
  previewSchema,
  changePlan,
} from "@/modules/planning/contracts";
import { withinWorkspace, allow } from "./auth";
import { open, seal, key } from "./crypto";
import type { Transaction } from "./db";
import { privateMode } from "./private";

export const policyDocument = z.union([
  previewSchema,
  z.strictObject({ op: z.literal("policyFile"), id: policyId }),
]);
export async function readPlan(tx: Transaction, workspaceId: string) {
  const row = await tx.planningBook.findUnique({ where: { workspaceId } });
  const revision = row?.revision ?? 0;
  const book = row
    ? planningSchema.parse(open(row.payload, [workspaceId, "planning", String(revision)]))
    : emptyBook();
  if (book.ownerSince && !privateMode()) throw Error("Private profile required");
  return { book, revision };
}
function proof(
  token: string | undefined,
  id: string,
  revision: number,
  document: string,
  until: number,
) {
  return createHmac("sha256", Buffer.from(hkdfSync("sha256", key(), id, "policy-review-v1", 32)))
    .update(JSON.stringify([token, id, revision, document, until]))
    .digest("hex");
}
export async function reviewPolicy(
  token: string | undefined,
  input: z.output<typeof policyDocument>,
) {
  return withinWorkspace(token, async (tx, id) => {
    await allow("workspace:" + id, 100, tx);
    const { book, revision } = await readPlan(tx, id);
    if (input.op === "policyFile") {
      const stored = book.policies.find((p) => extract(p.document)!.id === input.id);
      return stored ? { document: stored.document } : null;
    }
    const source = await tx.sourceRecord.findUniqueOrThrow({ where: { workspaceId: id } });
    if (open<{ datasetId: string }>(source.snapshot, [id, "source"]).datasetId === "personal")
      return null;
    const policy = extract(input.document);
    if (!policy || book.policies.some((p) => extract(p.document)!.id === policy.id)) return null;
    const until = Date.now() + 300000;
    return { policy, revision, until, proof: proof(token, id, revision, input.document, until) };
  });
}
export async function savePlan(
  tx: Transaction,
  token: string | undefined,
  id: string,
  input: z.output<typeof planningCommand>,
) {
  const { book, revision } = await readPlan(tx, id);
  const c = input.change;
  const conflict = [
    "budget",
    "record",
    "capture",
    "erase",
    "renameCategory",
    "cash",
    "register",
    "broker",
    "removeBroker",
    "unregister",
  ].includes(c.type)
    ? ("conflict" as const)
    : false;
  if (input.revision !== revision) return conflict;
  if (
    c.type === "verify" &&
    (c.until <= Date.now() ||
      !timingSafeEqual(
        Buffer.from(c.proof),
        Buffer.from(proof(token, id, revision, c.document, c.until)),
      ))
  )
    return false;
  const next = changePlan(book, c);
  if (!next) return false;
  return (await writePlan(tx, id, revision, next)) || conflict;
}

export async function writePlan(
  tx: Transaction,
  id: string,
  revision: number,
  next: z.output<typeof planningSchema>,
) {
  // Any later plan/journal change invalidates the previous undo payload.
  if (next.actionLog?.at(-1)?.revision !== revision + 1) delete next.inverse;
  if (next.voidUndo?.revision !== revision + 1) delete next.voidUndo;
  const data = {
    revision: revision + 1,
    payload: seal(next, [id, "planning", String(revision + 1)]),
  };
  const result =
    revision === 0
      ? await tx.planningBook.createMany({
          data: [{ workspaceId: id, ...data }],
          skipDuplicates: true,
        })
      : await tx.planningBook.updateMany({ where: { workspaceId: id, revision }, data });
  return result.count === 1;
}
