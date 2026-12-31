import assert from "node:assert/strict";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import { acquireWebLock } from "../infra/web-lock.mjs";
import { afterReadiness, allowedDesktopRequest, origin } from "../scripts/desktop-session.mjs";

const held = { rows: [{ held: true }] };
const slow = () => {
  throw Error("Query read timeout");
};
async function lock(steps) {
  const events = [],
    calls = [];
  const db = Object.assign(new EventEmitter(), {
    async connect() {},
    async end() {},
    async query(sql) {
      calls.push(sql);
      if (calls.length === 1) return { rows: [{ acquired: true }] };
      return steps.shift()();
    },
  });
  const lease = await acquireWebLock(
    "jarvis_test",
    (reason) => events.push(reason),
    (opts) => {
      assert.equal(opts.query_timeout, 3000);
      return db;
    },
  );
  return { db, events, calls, lease };
}
test("after a clock stall, stop admission until the original session proves lock ownership", async () => {
  const retry = Promise.withResolvers();
  const { calls, events, lease } = await lock([slow, () => retry.promise]);
  const check = lease.verify();
  await new Promise((r) => setImmediate(r));
  assert.equal(lease.ready(), false);
  await lease.verify();
  assert.equal(calls.length, 3);
  assert.match(calls[2], /pg_backend_pid/);
  assert.equal(calls.filter((q) => q.includes("pg_try_advisory_lock")).length, 1);
  retry.resolve(held);
  await check;
  assert.equal(lease.ready(), true);
  assert.deepEqual(events, []);
  await lease();
  assert.equal(lease.ready(), false);
});
test("real lock loss and persistent timeouts stop the instance exactly once", async () => {
  for (const steps of [
    [slow, slow],
    [() => ({ rows: [{ held: false }] })],
    [
      () => {
        throw Error("connection closed");
      },
    ],
  ]) {
    const { db, events, lease } = await lock(steps);
    await lease.verify();
    assert.equal(lease.ready(), false);
    db.emit("error", Error());
    db.emit("end");
    assert.equal(events.length, 1);
    await lease();
  }
});
test("a late probe cannot revive a disconnected session", async () => {
  const retry = Promise.withResolvers();
  const { db, events, lease } = await lock([slow, () => retry.promise]);
  const check = lease.verify();
  await new Promise((r) => setImmediate(r));
  db.emit("end");
  retry.resolve(held);
  await check;
  assert.equal(lease.ready(), false);
  assert.equal(events.length, 1);
  await lease();
});
test("only a readiness request can retry and rejected logins never replay", async () => {
  for (const status of [401, 403, 429, 503]) {
    const calls = [];
    await assert.rejects(
      afterReadiness(async (head) => {
        calls.push(head);
        return status;
      }),
    );
    assert.deepEqual(calls, status === 503 ? [true, true] : [true]);
  }
  const calls = [];
  await assert.rejects(
    afterReadiness(async (head) => {
      calls.push(head);
      if (!head) throw Error();
      return calls.length === 1 ? 503 : 204;
    }),
  );
  assert.deepEqual(calls, [true, true, false]);
});

test("the real certificate probe admits only the localhost document before login", () => {
  assert.equal(allowedDesktopRequest(origin + "/", "document", true), true);
  for (const type of ["script", "stylesheet", "image", "font", "fetch", "xhr"]) {
    assert.equal(allowedDesktopRequest(origin + "/", "" + type, true), false);
    assert.equal(allowedDesktopRequest(origin + "/asset", type, false), true);
  }
  assert.equal(allowedDesktopRequest(origin + "/api/private", "document", true), false);
  for (const probing of [false, true]) {
    for (const url of [
      "http://localhost:8443/",
      "https://localhost:8444/",
      "https://untrusted.invalid/",
    ])
      assert.equal(allowedDesktopRequest(url, "document", probing), false);
  }
});
