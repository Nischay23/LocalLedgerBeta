import { createHash, sign, verify, type KeyObject } from "node:crypto";
import { z } from "zod";
import type { Envelope } from "./crypto";

const digest = (data: Buffer) => createHash("sha256").update(data).digest("base64");
const receipt = z.strictObject({
  object: z.string().regex(/^\d{13}-[a-f0-9-]{36}\.jvb$/),
  version: z
    .string()
    .min(1)
    .max(1024)
    .refine((v) => v.trim() === v && v !== "null"),
  checksum: z.string().length(44),
  keyId: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  created: z.int().positive(),
  retainUntil: z.int().positive(),
});
type Receipt = z.output<typeof receipt>;
export type Store = {
  put: (request: {
    object: string;
    body: Buffer;
    mode: "COMPLIANCE";
    retainUntil: number;
    checksum: string;
    createOnly: true;
  }) => Promise<string>;
  read: (
    object: string,
    version: string,
  ) => Promise<{
    version: string;
    checksum: string;
    mode: string;
    retainUntil: number;
    body: Buffer;
  }>;
};
export type Proof = { receipt: Receipt; signature: string };
const signed = (entry: Receipt) =>
  Buffer.from(JSON.stringify(["jarvis-replica-v1", receipt.parse(entry)]));
async function checked(store: Store, entry: Receipt) {
  const row = await store.read(entry.object, entry.version);
  if (
    row.mode !== "COMPLIANCE" ||
    !Number.isSafeInteger(row.retainUntil) ||
    row.retainUntil < entry.retainUntil ||
    row.version !== entry.version ||
    row.checksum !== entry.checksum ||
    digest(row.body) !== entry.checksum
  )
    throw Error("Replica verification failed");
  return row.body;
}
export async function publish(
  store: Store,
  box: Envelope,
  options: Pick<Receipt, "created" | "retainUntil" | "object" | "keyId">,
  signer: KeyObject,
): Promise<Proof> {
  const body = Buffer.from(JSON.stringify(box));
  const checksum = digest(body);
  const draft = receipt.parse({ ...options, version: "pending", checksum });
  if (
    draft.retainUntil <= draft.created ||
    !draft.object.startsWith(String(draft.created) + "-") ||
    signer.asymmetricKeyType !== "ed25519"
  )
    throw Error("Invalid policy");
  const version = await store.put({
    object: draft.object,
    mode: "COMPLIANCE",
    body,
    checksum,
    retainUntil: draft.retainUntil,
    createOnly: true,
  });
  const entry = receipt.parse({ ...draft, version });
  await checked(store, entry);
  return { receipt: entry, signature: sign(null, signed(entry), signer).toString("base64") };
}
export async function retrieve(
  store: Store,
  proof: Proof,
  trusted: ReadonlyMap<string, KeyObject>,
  now: number,
) {
  const entry = receipt.parse(proof.receipt);
  const publicKey = trusted.get(entry.keyId);
  if (
    !publicKey ||
    publicKey.type !== "public" ||
    publicKey.asymmetricKeyType !== "ed25519" ||
    !verify(null, signed(entry), publicKey, Buffer.from(proof.signature, "base64"))
  )
    throw Error("Untrusted receipt");
  if (
    !Number.isSafeInteger(now) ||
    now < entry.created ||
    now - entry.created > 36 * 3600000 ||
    now >= entry.retainUntil
  )
    throw Error("Outside drill window");
  return JSON.parse((await checked(store, entry)).toString("utf8"));
}
