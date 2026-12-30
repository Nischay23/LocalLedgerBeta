import { privateMode, secret as credential } from "./private";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { z } from "zod";

const envelope = z.strictObject({
  version: z.literal(1),
  kid: z.string(),
  wrapped: z.string(),
  body: z.string(),
});
export type Envelope = z.infer<typeof envelope>;

export function key(
  name:
    | "DATA"
    | "SOURCE"
    | "NEXT"
    | "BACKUP"
    | "CONNECTOR"
    | "NEXT_CONNECTOR"
    | "EXPORT"
    | "ESCROW" = "DATA",
) {
  const hex = credential("JARVIS_" + name + "_KEY");
  if (!hex || !/^[a-f0-9]{64}$/i.test(hex) || /^([a-f0-9])\1+$/i.test(hex))
    throw new Error("Missing or invalid encryption key");
  const bytes = Buffer.from(hex, "hex");
  if (name === "NEXT") {
    for (const other of ["BACKUP", "CONNECTOR"] as const) {
      if ((privateMode() || process.env["JARVIS_" + other + "_KEY"]) && bytes.equals(key(other)))
        throw new Error("Keys must be independent");
    }
  }
  if (name !== "DATA" && name !== "CONNECTOR" && bytes.equals(key()))
    throw new Error("Keys must be independent");
  return bytes;
}

function fingerprint(secret: Buffer) {
  return createHash("sha256").update(secret).digest("hex").slice(0, 32);
}

function encrypt(plain: Buffer, secret: Buffer, context: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret, iv);
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64");
}

function decrypt(value: string, secret: Buffer, context: string) {
  const bytes = Buffer.from(value, "base64");
  if (bytes.length < 29 || bytes.toString("base64") !== value) throw new Error("Invalid envelope");
  const cipher = createDecipheriv("aes-256-gcm", secret, bytes.subarray(0, 12), {
    authTagLength: 16,
  });
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]);
}

export function seal(value: unknown, scope: string[], secret: Buffer = key()): Envelope {
  const dek = randomBytes(32);
  const aad = JSON.stringify(["jarvis", 1, ...scope]);
  try {
    return {
      version: 1,
      kid: fingerprint(secret),
      wrapped: encrypt(dek, secret, "dek:" + aad),
      body: encrypt(Buffer.from(JSON.stringify(value)), dek, "data:" + aad),
    };
  } finally {
    dek.fill(0);
  }
}

export function open<T = Record<string, unknown>>(
  input: unknown,
  scope: string[],
  secret: Buffer = key(),
): T {
  const box = envelope.parse(input);
  if (box.kid !== fingerprint(secret)) throw new Error("Wrong key version");
  const aad = JSON.stringify(["jarvis", 1, ...scope]);
  const dek = decrypt(box.wrapped, secret, "dek:" + aad);
  try {
    return JSON.parse(decrypt(box.body, dek, "data:" + aad).toString("utf8")) as T;
  } finally {
    dek.fill(0);
  }
}
export function connectorKey(fallback?: Buffer) {
  return privateMode() ? key("CONNECTOR") : (fallback ?? key());
}
