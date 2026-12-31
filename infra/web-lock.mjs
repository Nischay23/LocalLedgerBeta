import pg from "pg";

// One private web process per database. Session queues remain process-local.
// Keep this connection dedicated until the listener has finished draining.
export async function acquireWebLock(
  database,
  onLoss,
  createClient = (options) => new pg.Client(options),
) {
  if (!/^jarvis_[a-z0-9_]+$/.test(database ?? "")) throw Error("Invalid database");
  const client = createClient({
    host: "/run/postgresql",
    port: 5432,
    user: "jarvis_app",
    database,
    connectionTimeoutMillis: 3000,
    query_timeout: 3000,
  });
  let active = false;
  let ready = false;
  let checking = false;
  const lost = (cause) => {
    if (!active) return;
    active = false;
    ready = false;
    onLoss(cause instanceof Error ? "connection" : "closed");
  };
  client.on("error", lost);
  client.on("end", lost);
  try {
    await client.connect();
    const result = await client.query("SELECT pg_try_advisory_lock(112233, 11001) AS acquired");
    if (!result.rows[0]?.acquired) throw Error("Private instance already active");
    active = true;
    ready = true;
    // Suspend admission on an expired heartbeat. Verify ownership on the
    // exact same session. Never acquire a replacement or replay a write.
    const owns = async () =>
      (
        await client.query(
          "SELECT EXISTS (SELECT FROM pg_catalog.pg_locks WHERE locktype='advisory' AND pid=pg_backend_pid() AND classid=112233 AND objid=11001 AND objsubid=2 AND mode='ExclusiveLock' AND granted) AS held",
        )
      ).rows[0]?.held === true;
    const verify = async () => {
      if (!active || checking) return;
      checking = true;
      try {
        if (!(await owns())) lost();
      } catch (error) {
        ready = false;
        if (!active || error?.message !== "Query read timeout") lost(error);
        else {
          try {
            if (!(await owns())) lost();
            else if (active) ready = true;
          } catch (second) {
            lost(second);
          }
        }
      } finally {
        checking = false;
      }
    };
    const timer = setInterval(verify, 10000);
    timer.unref();
    const release = async () => {
      active = false;
      clearInterval(timer);
      await client.end();
    };
    return Object.assign(release, { ready: () => active && ready, verify });
  } catch (error) {
    await client.end();
    throw error;
  }
}
