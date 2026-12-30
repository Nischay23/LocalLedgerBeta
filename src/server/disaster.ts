import { open as file, readFile } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { key, open, seal, type Envelope } from "./crypto";
import { z } from "zod";

export async function writeVerified(path: string, box: Envelope, scope: string[], secret: Buffer) {
  if (!isAbsolute(path)) throw Error("Absolute destination required");
  const handle = await file(path, "wx", 0o600);
  try {
    await handle.writeFile(JSON.stringify(box));
    await handle.sync();
  } finally {
    await handle.close();
  }
  const stored = JSON.parse(await readFile(path, "utf8"));
  open(stored, scope, secret);
  if (JSON.stringify(stored) !== JSON.stringify(box)) throw Error("Archive verification failed");
}
export async function replicate(box: Envelope, local: string, remote: string) {
  if (!remote.endsWith(".jvb") || !local.endsWith(".jvb") || resolve(local) === resolve(remote))
    throw Error("Independent destinations required");
  for (const path of [local, remote])
    await writeVerified(path, box, ["backup", "v1"], key("BACKUP"));
}
export function escrow() {
  const backup = key("BACKUP"),
    wrapping = key("ESCROW");
  if (backup.equals(wrapping)) throw Error("Independent custody required");
  return seal(backup.toString("hex"), ["backup-key", "v1"], wrapping);
}
export function recoverKey(box: unknown) {
  return Buffer.from(
    z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .parse(open(box, ["backup-key", "v1"], key("ESCROW"))),
    "hex",
  );
}
