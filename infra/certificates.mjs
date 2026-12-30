import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
export function issueFixtures() {
  const ssl = (...args) => execFileSync("openssl", args, { stdio: "ignore" });
  ssl(
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    "ca.key",
    "-out",
    "device-ca.crt",
    "-subj",
    "/CN=Demo CA",
    "-days",
    "1",
  );
  for (const id of ["tls", "enrolled", "other"]) {
    ssl(
      "req",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      id + ".key",
      "-out",
      id + ".csr",
      "-subj",
      "/CN=" + id,
    );
    writeFileSync(
      "ext",
      id === "tls"
        ? "subjectAltName=DNS:localhost,IP:127.0.0.1,DNS:desktop.example.ts.net,DNS:another.example.ts.net\nextendedKeyUsage=serverAuth"
        : "extendedKeyUsage=clientAuth",
    );
    ssl(
      "x509",
      "-req",
      "-in",
      id + ".csr",
      "-CA",
      "device-ca.crt",
      "-CAkey",
      "ca.key",
      "-CAcreateserial",
      "-out",
      id + ".crt",
      "-days",
      "1",
      "-extfile",
      "ext",
    );
  }
}
