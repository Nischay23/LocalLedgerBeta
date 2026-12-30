import { connect } from "../src/server/db";
import { privateMode } from "../src/server/private";
import { key } from "../src/server/crypto";
import { rotateConnectors } from "../src/server/rotate-connectors";

async function main() {
  if (!privateMode()) throw Error();
  const db = connect(undefined, true);
  const active = key("CONNECTOR"),
    next = key("NEXT_CONNECTOR");
  try {
    if (active.equals(key())) throw Error();
    await rotateConnectors(db, active, next);
    console.log("security.connector_rotation_verified");
  } finally {
    active.fill(0);
    next.fill(0);
    await db.$disconnect();
  }
}
main().catch(() => {
  console.error("security.connector_rotation_failed");
  process.exitCode = 1;
});
