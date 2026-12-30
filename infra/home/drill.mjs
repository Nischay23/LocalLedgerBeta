import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
try {
  if (process.env.JARVIS_DATABASE !== "jarvis_home_restore_test") throw Error();
  const { escrow, capsule, receipt } = JSON.parse(readFileSync(0, "utf8"));
  if (!/^[a-f0-9]{64}$/.test(escrow)) throw Error();
  const dir = "/tmp/credentials";
  mkdirSync(dir, { mode: 0o700 });
  const save = (name, value) => writeFileSync(dir + "/" + name, value, { flag: "wx", mode: 0o400 });
  for (const name of ["DATA", "CONNECTOR"])
    save("JARVIS_" + name + "_KEY", randomBytes(32).toString("hex"));
  save("JARVIS_ESCROW_KEY", escrow);
  save("recovery.jvk", capsule);
  if (receipt) save("receipt.jrr", receipt);
  execFileSync(process.execPath, ["/app/archive.cjs", "drill"], {
    env: {
      ...process.env,
      CREDENTIALS_DIRECTORY: dir,
      JARVIS_ESCROW_PATH: dir + "/recovery.jvk",
      JARVIS_OFFSITE_PATH: "/snapshot.jvb",
    },
    stdio: ["ignore", "inherit", "inherit"],
  });
} catch {
  console.error("security.drill_failed");
  process.exitCode = 1;
}
