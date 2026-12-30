import { constants, openSync, closeSync, fstatSync, readFileSync } from "node:fs";
import { join, isAbsolute } from "node:path";
export function privateHome() {
  return (
    privateMode() &&
    process.env.APP_BASE_URL === "https://localhost:8443" &&
    !!process.env.JARVIS_EDGE_PROOF
  );
}
export function privateMode() {
  const profile = process.env.JARVIS_PROFILE;
  if (profile !== undefined && profile !== "private" && profile !== "local")
    throw Error("Invalid profile");
  return profile === "private";
}
export function secret(name: string) {
  if (!privateMode()) return process.env[name];
  const dir = process.env.CREDENTIALS_DIRECTORY;
  if (!dir || !isAbsolute(dir) || !/^[A-Z_]+$/.test(name) || process.env[name] !== undefined)
    throw Error("Invalid credential source");
  const fd = openSync(
    join(dir, name),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > 8192 || (info.mode & 0o077) !== 0)
      throw Error("Unsafe credential");
    return readFileSync(fd, "utf8").trim();
  } finally {
    closeSync(fd);
  }
}
export function privateDatabase(admin: boolean | "sync") {
  const database = process.env.JARVIS_DATABASE;
  if (!database || !/^jarvis_[a-z0-9_]+$/.test(database)) throw Error("Invalid private database");
  return {
    host: "/run/postgresql",
    port: 5432,
    user: admin === "sync" ? "jarvis_sync" : admin ? "jarvis_migrator" : "jarvis_app",
    database,
  };
}
