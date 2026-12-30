// Deliberately accept only simple loopback URLs. Driver options could replace the host or role.
export function databaseUrl(value: string | undefined, admin: boolean | "sync" = false) {
  if (value) {
    try {
      const parsed = new URL(value);
      if (
        ["postgresql:", "postgres:"].includes(parsed.protocol) &&
        ["127.0.0.1", "localhost"].includes(parsed.hostname) &&
        !parsed.search &&
        !parsed.hash &&
        parsed.password &&
        /^\/[a-z][a-z0-9_]*$/.test(parsed.pathname) &&
        parsed.username ===
          (admin === "sync" ? "jarvis_sync" : admin ? "jarvis_migrator" : "jarvis_app")
      )
        return value;
    } catch {
      // Never propagate URL parsing errors containing credentials.
    }
  }
  throw new Error("Expected a local database with the appropriate role");
}
