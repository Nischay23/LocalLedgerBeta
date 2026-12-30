import { createHash, createHmac } from "node:crypto";
import type { Transaction } from "./db";
import { key } from "./crypto";
export const issuer = (secret: Buffer = key()) =>
  createHmac("sha256", secret).update("jarvis/session-issuer/v1").digest("hex");
export async function installAuthority(tx: Transaction, secret: Buffer = key(), replace = false) {
  const verifier = createHash("sha256").update(issuer(secret)).digest("hex");
  const row = await tx.sessionAuthority.upsert({
    where: { id: 1 },
    create: { id: 1, verifier },
    update: replace ? { verifier } : {},
  });
  if (row.verifier !== verifier) throw Error("Authority key mismatch");
}
