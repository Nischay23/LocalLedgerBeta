import { createHmac, hkdfSync, timingSafeEqual, randomUUID } from "node:crypto";
import type { z } from "zod";
import type { assistantCommand } from "@/modules/jarvis/action-contracts";
import { propose } from "@/modules/jarvis/propose";
import { key } from "./crypto";
import { readPlan, writePlan } from "./planning";
import type { Transaction } from "./db";

// No provider call can reach this handler. Recompute the exact preview under the
// same journal lock on both requests. Only the owner client returns the proof.
export async function reviewAction(
  tx: Transaction,
  workspaceId: string,
  token: string | undefined,
  request: z.output<typeof assistantCommand>,
) {
  const { book, revision } = await readPlan(tx, workspaceId);
  const { approval, draft } = request;
  if (!token || revision !== request.revision) return "conflict";
  const now = Date.now();
  const result = propose(book, revision, draft, new Date(now).toISOString(), randomUUID());
  if (!result) return "invalid";
  const { before, after, next } = result;
  const until = approval?.until ?? now + 120000;
  const proof = createHmac(
    "sha256",
    Buffer.from(hkdfSync("sha256", key(), workspaceId, "action-review-v1", 32)),
  )
    .update(JSON.stringify([token, workspaceId, revision, draft, before, after, until]))
    .digest("hex");
  if (!approval) return { before, after, until, proof };
  if (
    until <= now ||
    !timingSafeEqual(Buffer.from(proof, "hex"), Buffer.from(approval.proof, "hex"))
  )
    return "conflict";
  return (await writePlan(tx, workspaceId, revision, next)) ? "saved" : "conflict";
}
