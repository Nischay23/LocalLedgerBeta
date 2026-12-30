import { statSync, readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { connect } from "node:tls";
import { X509Certificate } from "node:crypto";
import { once } from "node:events";

try {
  if (process.env.JARVIS_PROFILE !== "private" || process.getuid() === 0) throw Error();
  if (process.argv[2] === "worker") {
    const age = Date.now() - statSync("/run/jarvis-worker/heartbeat").mtimeMs;
    if (age < 0 || age > 180000) throw Error();
  } else {
    execFileSync(process.execPath, ["health.cjs"], { timeout: 5000, stdio: "ignore" });
    // Pin the presented local certificate without handing the probe an owner's key.
    const expected = new X509Certificate(
      readFileSync(
        process.env.CREDENTIALS_DIRECTORY +
          (existsSync(process.env.CREDENTIALS_DIRECTORY + "/remote")
            ? "/remote/tls.crt"
            : "/tls.crt"),
      ),
    );
    const socket = connect({
      host: "127.0.0.1",
      servername: "localhost",
      port: 8443,
      ca: expected.toString(),
      minVersion: "TLSv1.3",
      allowPartialTrustChain: true,
    });
    socket.setTimeout(2500, () => socket.destroy(Error()));
    try {
      await once(socket, "secureConnect");
      if (
        !socket.authorized ||
        socket.getPeerCertificate().fingerprint256 !== expected.fingerprint256
      )
        throw Error();
    } finally {
      socket.destroy();
    }
  }
  console.log("private.smoke_ok");
} catch {
  console.error("private.smoke_failed");
  process.exitCode = 1;
}
