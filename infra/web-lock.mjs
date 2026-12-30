import pg from "pg";

// One private web process per database. Session queues remain process-local.
// Keep this connection dedicated until the listener has finished draining.
export async function acquireWebLock(database, onLoss) {
  if (!/^jarvis_[a-z0-9_]+$/.test(database ?? "")) throw Error("Invalid database");
  const client = new pg.Client({
    host: "/run/postgresql",
    port: 5432,
    user: "jarvis_app",
    database,
    connectionTimeoutMillis: 3000,
    query_timeout: 3000,
  });
  let active = false;
  const lost = () => {
    if (!active) return;
    active = false;
    onLoss();
  };
  client.on("error", lost);
  client.on("end", lost);
  try {
    await client.connect();
    const result = await client.query("SELECT pg_try_advisory_lock(112233, 11001) AS acquired");
    if (!result.rows[0]?.acquired) throw Error("Private instance already active");
    active = true;
    const timer = setInterval(() => {
      if (active) void client.query("SELECT 1").catch(lost);
    }, 10000);
    timer.unref();
    return async () => {
      active = false;
      clearInterval(timer);
      await client.end();
    };
  } catch (error) {
    await client.end();
    throw error;
  }
}
