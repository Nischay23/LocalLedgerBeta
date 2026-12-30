import { execFileSync } from "node:child_process";
import { randomBytes, X509Certificate, randomUUID } from "node:crypto";
import { chownSync, readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs";

const key = () => randomBytes(32).toString("hex");
const op = process.argv[2];
const write = (name, value, uid) => {
  writeFileSync(name, value, { flag: "wx", mode: 0o400 });
  if (uid !== undefined) chownSync(name, uid, 999);
};
const job = (file, action, extra = {}) =>
  execFileSync(process.execPath, ["/app/" + file + ".cjs", action], {
    env: { ...process.env, ...extra },
    stdio: ["ignore", "inherit", "inherit"],
  });
function prepare({ tail, pin, escrow, phonePin }) {
  if (tail && !/^[a-z0-9][a-z0-9-]{0,62}\.[a-z0-9][a-z0-9-]{0,62}\.ts\.net$/.test(tail))
    throw Error();
  const enroll = op === "enroll";
  if (enroll && (!tail || readFileSync("/web/host", "utf8") !== "")) throw Error();
  const credentials = enroll ? "/web/next" : "/web";
  for (const v of [pin, ...(enroll ? [] : [escrow]), ...(tail ? [phonePin] : [])])
    if (!/^[a-f0-9]{64}$/.test(v)) throw Error();
  if (tail && phonePin === pin) throw Error();
  if (enroll) mkdirSync(credentials, { mode: 0o755 });
  process.chdir("/tmp");
  process.umask(0o077);
  const ssl = (...args) =>
    execFileSync("openssl", args, { input: pin + "\n", stdio: ["pipe", "ignore", "pipe"] });
  ssl(
    "req",
    "-x509",
    "-newkey",
    "rsa:3072",
    "-nodes",
    "-subj",
    "/CN=Assistant local " + randomUUID(),
    "-days",
    "365",
    "-keyout",
    "ca.key",
    "-out",
    "ca.crt",
    "-addext",
    "basicConstraints=critical,CA:TRUE,pathlen:0",
    "-addext",
    "keyUsage=critical,keyCertSign,cRLSign",
  );
  const registry = {};
  for (const id of ["tls", "owner", ...(tail ? ["phone"] : [])]) {
    ssl(
      "req",
      "-newkey",
      "rsa:3072",
      "-nodes",
      "-subj",
      "/CN=" + id,
      "-keyout",
      id + ".key",
      "-out",
      id + ".csr",
    );
    writeFileSync(
      "ext",
      "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\n" +
        (id === "tls"
          ? "extendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,IP:127.0.0.1" +
            (tail ? ",DNS:" + tail : "")
          : "extendedKeyUsage=clientAuth"),
    );
    ssl(
      "x509",
      "-req",
      "-in",
      id + ".csr",
      "-CA",
      "ca.crt",
      "-CAkey",
      "ca.key",
      "-CAcreateserial",
      "-days",
      "180",
      "-extfile",
      "ext",
      "-out",
      id + ".crt",
    );
    if (id === "tls") continue;
    execFileSync(
      "openssl",
      [
        "pkcs12",
        "-export",
        "-in",
        id + ".crt",
        "-inkey",
        id + ".key",
        // Android KeyChain must be able to return the private home issuer.
        ...(id === "phone" ? ["-certfile", "ca.crt"] : []),
        "-passout",
        "stdin",
        "-out",
        id + ".p12",
      ],
      { input: (id === "owner" ? pin : phonePin) + "\n", stdio: ["pipe", "ignore", "pipe"] },
    );
    write("/kit/" + id + ".p12", readFileSync(id + ".p12"));
    const fp = new X509Certificate(readFileSync(id + ".crt")).fingerprint256
      .replaceAll(":", "")
      .toLowerCase();
    registry[fp] = "owner";
  }
  write("/kit/home.crt", readFileSync("ca.crt"));
  write(credentials + "/devices.json", JSON.stringify(registry), 1);
  write(credentials + "/host", tail, 1);
  write(credentials + "/device-ca.crt", readFileSync("ca.crt"), 1);
  for (const file of ["tls.key", "tls.crt"]) write(credentials + "/" + file, readFileSync(file), 1);
  if (enroll) {
    renameSync(credentials, "/web/remote");
    return;
  }
  for (const name of ["DATA", "CONNECTOR", "BACKUP"]) {
    const value = key(),
      file = "/JARVIS_" + name + "_KEY";
    write("/admin" + file, value, 2);
    if (name !== "BACKUP") write("/web" + file, value, 1);
    if (name === "CONNECTOR") write("/worker" + file, value, 5);
  }
  // Only transient files on tmpfs are available to the bootstrap subprocess.
  mkdirSync("/tmp/bootstrap");
  for (const name of ["DATA", "BACKUP"])
    write("/tmp/bootstrap/JARVIS_" + name + "_KEY", readFileSync("/admin/JARVIS_" + name + "_KEY"));
  write("/tmp/bootstrap/JARVIS_ESCROW_KEY", escrow);
  job("archive", "escrow", {
    CREDENTIALS_DIRECTORY: "/tmp/bootstrap",
    JARVIS_ESCROW_PATH: "/kit/recovery.jvk",
  });
}
try {
  if (op === "init" || op === "enroll") prepare(JSON.parse(readFileSync(0, "utf8")));
  else if (op === "backup") {
    const file = Date.now() + "-" + randomUUID() + ".jvb";
    job("archive", "backup", {
      JARVIS_BACKUP_PATH: "/primary/" + file,
      JARVIS_OFFSITE_PATH: "/copies/" + file,
      JARVIS_HOME_RECEIPT: "1",
    });
    console.info("security.home_archive " + file);
  } else if (op === "create") {
    const value = readFileSync(0, "utf8").trim();
    if (!/^[a-f0-9]{64}$/.test(value)) throw Error();
    const dir = "/tmp/credentials";
    mkdirSync(dir, { mode: 0o700 });
    const extra = { CREDENTIALS_DIRECTORY: dir };
    write(dir + "/JARVIS_USERNAME", "owner");
    write(dir + "/JARVIS_PASSWORD", value);
    write(dir + "/JARVIS_DATA_KEY", readFileSync("/admin/JARVIS_DATA_KEY"));
    job("accounts", "create", extra);
  } else throw Error();
} catch {
  console.error("security.home_operation_failed");
  process.exitCode = 1;
}
