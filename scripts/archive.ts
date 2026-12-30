import { readFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import {
  backup,
  restore,
  reencrypt,
  recoveryRoster,
  restoreReconciled,
} from "../src/server/archive";
import { connect } from "../src/server/db";
import { key, open, seal } from "../src/server/crypto";
import { privateMode } from "../src/server/private";
import { escrow, recoverKey, replicate, writeVerified } from "../src/server/disaster";
async function main() {
  const op = process.argv[2];
  const escrowPath = process.env.JARVIS_ESCROW_PATH ?? "";
  if (op === "escrow") {
    await writeVerified(escrowPath, escrow(), ["backup-key", "v1"], key("ESCROW"));
    console.info("security.escrow_verified");
    return;
  }
  const recovery = op === "restore" || op === "drill";
  const target = recovery ? process.env.RESTORE_DATABASE_URL : process.env.MIGRATION_DATABASE_URL;
  if (
    recovery &&
    !(privateMode()
      ? process.env.JARVIS_DATABASE?.endsWith("_restore_test")
      : target && new URL(target).pathname.endsWith("_restore_test"))
  )
    throw Error();
  const db = connect(target, true);
  try {
    if (op === "rotate" || op === "encrypt") {
      console.log("Verified", await reencrypt(db, op === "rotate"));
      return;
    }
    const remote = process.env.JARVIS_OFFSITE_PATH;
    const path = op === "drill" ? remote : process.env.JARVIS_BACKUP_PATH;
    if (!path || !isAbsolute(path) || !path.endsWith(".jvb")) throw Error();
    if (op === "backup") {
      const archive = await backup(db);
      if (remote) await replicate(archive, path, remote);
      else if (privateMode()) throw Error();
      else await writeVerified(path, archive, ["backup", "v1"], key("BACKUP"));
      if (privateMode() && process.env.JARVIS_HOME_RECEIPT === "1" && remote) {
        // Receipt describes the source at backup time, never a claim about later deletions.
        const roster = await recoveryRoster(db, archive);
        const scope = ["home-recovery", "v1"];
        const secret = key("BACKUP");
        const receipt = seal({ ...roster, createdAt: new Date().toISOString() }, scope, secret);
        for (const destination of [path, remote])
          await writeVerified(destination + ".jrr", receipt, scope, secret);
      }
      console.info("security.archive_verified");
    } else if (recovery) {
      const recovered =
        op === "drill" ? recoverKey(JSON.parse(await readFile(escrowPath, "utf8"))) : key("BACKUP");
      try {
        const box = JSON.parse(await readFile(path, "utf8"));
        if (
          privateMode() &&
          op === "drill" &&
          process.env.JARVIS_DATABASE === "jarvis_home_restore_test"
        ) {
          const receipt = open<{ challenge: string; proof: unknown; createdAt: string }>(
            JSON.parse(await readFile("/tmp/credentials/receipt.jrr", "utf8")),
            ["home-recovery", "v1"],
            recovered,
          );
          const counts = await restoreReconciled(
            db,
            box,
            recovered,
            receipt.proof,
            receipt.challenge,
          );
          if (
            counts.users !== 1 ||
            (await db.session.count()) ||
            (await db.recovery.count()) ||
            (await db.user.count({ where: { passwordHash: { not: "locked" } } }))
          )
            throw Error();
          console.info("security.reconciled_locked_restore");
        } else if (!privateMode() && op === "restore") {
          const source = connect(process.env.MIGRATION_DATABASE_URL, true);
          try {
            const { proof, challenge } = await recoveryRoster(
              source,
              box,
              process.env.JARVIS_SOURCE_KEY ? key("SOURCE") : key(),
            );
            await restoreReconciled(db, box, recovered, proof, challenge);
          } finally {
            await source.$disconnect();
          }
        } else await restore(db, box, recovered);
      } finally {
        recovered.fill(0);
      }
      console.info("security.restore_verified");
    } else throw Error();
  } finally {
    await db.$disconnect();
  }
}
main().catch(() => {
  console.error("security.archive_failed");
  process.exitCode = 1;
});
