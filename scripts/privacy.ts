import { connect } from "../src/server/db";
import { installAuthority } from "../src/server/authority";
import { exportAccount } from "../src/server/archive";
import { eraseAccount, retention, target } from "../src/server/lifecycle";
import { key } from "../src/server/crypto";
import { writeVerified } from "../src/server/disaster";
import { secret } from "../src/server/private";

async function main() {
  const db = connect(process.env.MIGRATION_DATABASE_URL, true);
  const op = process.argv[2];
  try {
    if (op === "prune") await retention(db);
    else if (op === "authority") await installAuthority(db);
    else {
      const subject = target(secret("JARVIS_USERNAME"), secret("JARVIS_WORKSPACE"));
      if (op === "export") {
        const box = await exportAccount(db, subject.username, subject.workspaceId);
        await writeVerified(
          process.env.JARVIS_EXPORT_PATH ?? "",
          box,
          ["account-export", "v1"],
          key("EXPORT"),
        );
      } else if (op === "erase")
        await eraseAccount(db, subject, secret("JARVIS_ERASE_CONFIRM") ?? "");
      else throw Error();
    }
    console.info("security.maintenance", op, "completed");
  } finally {
    await db.$disconnect();
  }
}
main().catch(() => {
  console.error("security.maintenance_failed");
  process.exitCode = 1;
});
