import { issuer } from "./authority";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { assertIsolation, database, type Transaction } from "./db";

export const credentials = z.strictObject({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_]{2,31}$/),
  password: z.string().min(15).max(128),
});
export const sessionSeconds = 30 * 60;
export const cookieName = "__Host-jarvis";
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export class Denied extends Error {}
export class Throttled extends Error {}

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(
      password,
      salt,
      32,
      { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 },
      (error, key) => {
        if (error) reject(error);
        else resolve(key);
      },
    );
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return ["scrypt-v1", salt, (await derive(password, salt)).toString("hex")].join("$");
}

export async function allow(bucket: string, limit: number, tx: Transaction = database()) {
  const [attempt] = await tx.$queryRaw<{ count: number }[]>`
    INSERT INTO "Attempt" ("bucket","count","expiresAt")
    VALUES (${bucket},1,now()+interval '5 minutes')
    ON CONFLICT ("bucket") DO UPDATE SET
      "count" = CASE WHEN "Attempt"."expiresAt" <= now() THEN 1 ELSE "Attempt"."count"+1 END,
      "expiresAt" = CASE WHEN "Attempt"."expiresAt" <= now() THEN excluded."expiresAt" ELSE "Attempt"."expiresAt" END
    RETURNING "count"`;
  if (!attempt || attempt.count > limit) throw new Throttled();
}

// Bound concurrent memory-hard jobs as well as persisted per-name and global attempts.
let active = 0;
export function bind(token: string, device?: string) {
  // A certificate removed and later re-enrolled must never revive an old session.
  return device
    ? digest("device/" + device + "/" + (process.env.JARVIS_EDGE_PROOF ?? "") + "/" + token)
    : token;
}
export async function login(
  { username, password }: z.output<typeof credentials>,
  old?: string,
  device?: string,
) {
  if (active >= 2) throw new Throttled();
  active++;
  try {
    const db = database();
    await allow("local", 40);
    if (device) await allow("device:" + digest(device), 12);
    await allow(digest(username), 6);
    const findUser = async (tx: Transaction) => {
      await tx.$queryRaw`SELECT set_config('jarvis.login',${username},true)`;
      return tx.user.findUnique({ where: { username } });
    };
    const user = await db.$transaction(findUser);
    const [version, salt, key] = user?.passwordHash.split("$") ?? [];
    const actual = await derive(password, salt ?? "0".repeat(32));
    const matches = timingSafeEqual(actual, Buffer.from(key ?? "0".repeat(64), "hex"));
    if (!user || version !== "scrypt-v1" || !matches) throw new Denied();
    const token = randomBytes(32).toString("hex");
    await db.$transaction(async (tx) => {
      await assertIsolation(tx);
      await lockAccount(tx, user.id);
      if ((await findUser(tx))?.passwordHash !== user.passwordHash) throw new Denied();
      await tx.attempt.deleteMany({
        where: { OR: [{ bucket: digest(username) }, { expiresAt: { lte: new Date() } }] },
      });
      if (old) await revoke(tx, old);
      const bound = bind(token, device);
      await present(tx, bound);
      await tx.$queryRaw`SELECT set_config('jarvis.authority',${issuer()},true)`;
      await tx.session.create({
        data: {
          digest: digest(bound),
          userId: user.id,
          expiresAt: new Date(Date.now() + sessionSeconds * 1000),
        },
      });
    });
    return token;
  } finally {
    active--;
  }
}

export async function lockAccount(tx: Transaction, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id},0))`;
}
async function present(tx: Transaction, token: string) {
  await tx.$queryRaw`SELECT set_config('jarvis.session',${digest(token)},true)`;
}
async function revoke(tx: Transaction, token: string) {
  await present(tx, token);
  await tx.session.deleteMany({ where: { digest: digest(token) } });
}
export async function logout(token: string | undefined) {
  if (token) await database().$transaction((tx) => revoke(tx, token));
}

const idleMs = 10 * 60 * 1000;
// Every session touch takes the same exclusive row lock. Queue before
// borrowing a connection, including write and chat transactions. Check
// expiry, revocation and ownership again when each transaction starts.
const sessionQueues = new Map<string, { tail: Promise<void>; size: number }>();
let pending = 0;
export async function withinWorkspace<T>(
  token: string | undefined,
  run: (tx: Transaction, workspaceId: string, expiresAt: number) => Promise<T>,
) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new Denied();
  const id = digest(token);
  const queue = sessionQueues.get(id) ?? { tail: Promise.resolve(), size: 0 };
  if (queue.size >= 12 || pending >= 48) throw new Throttled();
  pending++;
  queue.size++;
  const result = queue.tail.then(() =>
    database().$transaction(async (tx) => {
      await assertIsolation(tx);
      await present(tx, token);
      const now = new Date();
      const where = { digest: digest(token) };
      const touched = await tx.session.updateMany({
        where: {
          ...where,
          expiresAt: { gt: now },
          lastSeenAt: { gt: new Date(now.getTime() - idleMs) },
        },
        data: { lastSeenAt: now },
      });
      if (!touched.count) throw new Denied();
      const session = await tx.session.findUnique({
        where,
        select: { userId: true, expiresAt: true },
      });
      if (!session) throw new Denied();
      const workspace = await tx.workspace.findUnique({
        where: { ownerId: session.userId },
        select: { id: true },
      });
      if (!workspace) throw new Denied();
      await tx.$queryRaw`SELECT set_config('jarvis.workspace',${workspace.id},true)`;
      return run(tx, workspace.id, Math.min(now.getTime() + idleMs, session.expiresAt.getTime()));
    }),
  );
  queue.tail = result.then(
    () => {},
    () => {},
  );
  sessionQueues.set(id, queue);
  try {
    return await result;
  } finally {
    pending--;
    if (--queue.size === 0) sessionQueues.delete(id);
  }
}
