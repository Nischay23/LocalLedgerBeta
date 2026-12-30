import { secret } from "../src/server/private";
import { recovery } from "../src/server/recovery";
import { connect } from "../src/server/db";
import { provision, seed } from "../src/server/provision";

async function main() {
  const admin = connect(process.env.MIGRATION_DATABASE_URL, true);
  try {
    if (process.argv[2] === "seed")
      await seed(admin, secret("JARVIS_SEED_A"), secret("JARVIS_SEED_B"));
    else if (process.argv[2] === "create")
      await provision(admin, {
        username: secret("JARVIS_USERNAME"),
        password: secret("JARVIS_PASSWORD"),
      });
    else if (process.argv[2] === "issue" || process.argv[2] === "redeem")
      await recovery(admin, process.argv[2], {
        username: secret("JARVIS_USERNAME"),
        code: secret("JARVIS_RECOVERY_CODE"),
        password: secret("JARVIS_PASSWORD"),
      });
    else throw new Error();
  } finally {
    await admin.$disconnect();
  }
}
main().catch(() => {
  console.error(
    "Provisioning failed. Check local configuration, migrations, username availability and password requirements.",
  );
  process.exitCode = 1;
});
