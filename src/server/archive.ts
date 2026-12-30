import { installAuthority } from "./authority";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { connectorKey } from "./crypto";
import { archiveOnly, connectorSchema } from "./connectors";
import { isDeepStrictEqual } from "node:util";
import { bookSchema } from "@/modules/portfolio/book";
import { planningSchema } from "@/modules/planning/contracts";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { loadDataset } from "@/modules/finance/schema";
import type { Transaction } from "./db";
import { key, open, seal } from "./crypto";

// Offline, bounded synthetic snapshots. No password hashes, sessions, challenges or limiter state.
const consistent = { isolationLevel: "Serializable" as const, timeout: 120000 };
const orderBy = [{ workspaceId: "asc" as const }, { id: "asc" as const }];

async function snapshot(tx: Transaction, secret: Buffer, upgrade = false, only?: string) {
  const where = only ? { workspaceId: only } : {};
  function decode(input: unknown, scope: string[], legacy: unknown = input) {
    if (upgrade && input && typeof input === "object" && !("wrapped" in input))
      return legacy as Record<string, unknown>;
    return open(input, scope, secret);
  }
  const users = await tx.user.findMany({
    where: only ? { workspace: { is: { id: only } } } : {},
    orderBy: { id: "asc" },
    select: { id: true, username: true },
  });
  const workspaces = await tx.workspace.findMany({
    where: only ? { id: only } : {},
    orderBy: { id: "asc" },
  });
  const sources = (await tx.sourceRecord.findMany({ where, orderBy: { workspaceId: "asc" } })).map(
    (s) => ({ ...s, snapshot: decode(s.snapshot, [s.workspaceId, "source"]) }),
  );
  const accounts = (await tx.account.findMany({ where, orderBy })).map((a) => ({
    ...a,
    details: decode(a.details, [a.workspaceId, "account", a.id]),
  }));
  const entries = (await tx.ledgerEntry.findMany({ where, orderBy })).map(
    ({ id, workspaceId, accountId, amountMinor, currency, details }) => ({
      id,
      workspaceId,
      accountId,
      details: decode(details, [workspaceId, "entry", id, accountId], {
        ...(details as object),
        amount: { amount_minor: amountMinor?.toString(), currency },
      }),
    }),
  );
  const conversations = (await tx.conversation.findMany({ where, orderBy })).map(
    ({ workspaceId, id, createdAt, pinned, question, reply }) => ({
      workspaceId,
      id,
      createdAt,
      pinned,
      reply: decode(reply, [workspaceId, "conversation", id], { question, reply }),
    }),
  );
  const imports = (await tx.importBatch.findMany({ where, orderBy })).map((b) => ({
    ...b,
    payload: open(b.payload, [b.workspaceId, "import", b.id], secret),
    original: b.original
      ? open<string>(b.original, [b.workspaceId, "statement", b.id], secret)
      : null,
  }));
  const documents = (await tx.vaultDocument.findMany({ where, orderBy })).map((d) => ({
    ...d,
    payload: open<string>(d.payload, [d.workspaceId, "document", d.id], secret),
  }));
  if (users.length !== workspaces.length || sources.length !== users.length)
    throw new Error("Incomplete workspace");
  for (const source of sources) {
    const belongs = (r: { workspaceId: string }) => r.workspaceId === source.workspaceId;
    loadDataset({
      ...source.snapshot,
      accounts: accounts.filter(belongs).map((a) => ({ ...a.details, id: a.id })),
      transactions: entries
        .filter(belongs)
        .map((t) => ({ ...t.details, id: t.id, accountId: t.accountId })),
    });
  }
  const plans = (await tx.planningBook.findMany({ where, orderBy: { workspaceId: "asc" } })).map(
    ({ workspaceId, revision, payload }) => ({
      workspaceId,
      revision,
      book: planningSchema.parse(
        open(payload, [workspaceId, "planning", String(revision)], secret),
      ),
    }),
  );
  const connectors = (
    await tx.connectorBook.findMany({ where, orderBy: { workspaceId: "asc" } })
  ).map(({ workspaceId, revision, payload }) => ({
    workspaceId,
    revision,
    book: connectorSchema.parse(
      open(payload, [workspaceId, "connectors", String(revision)], connectorKey(secret)),
    ),
  }));
  const portfolios = (
    await tx.portfolioBook.findMany({ where, orderBy: { workspaceId: "asc" } })
  ).map(({ workspaceId, revision, payload }) => ({
    workspaceId,
    revision,
    book: bookSchema.parse(open(payload, [workspaceId, "portfolio", String(revision)], secret)),
  }));
  return {
    users,
    workspaces,
    sources,
    accounts,
    entries,
    conversations,
    documents,
    imports,
    portfolios,
    plans,
    connectors,
  };
}
type Snapshot = Awaited<ReturnType<typeof snapshot>>;

async function write(tx: Transaction, data: Snapshot, secret: Buffer, restore: boolean) {
  if (restore) {
    if (!data.users.length || (await tx.user.count()) || (await tx.attempt.count()))
      throw new Error("Restore requires a new database");
    // Explicit projection prevents old credentials from being reactivated.
    await tx.user.createMany({
      data: data.users.map(({ id, username }) => ({ id, username, passwordHash: "locked" })),
    });
    await tx.workspace.createMany({ data: data.workspaces });
  }
  const sources = data.sources.map(({ workspaceId, importedAt, snapshot }) => ({
    workspaceId,
    importedAt,
    snapshot: seal(snapshot, [workspaceId, "source"], secret),
  }));
  if (restore) await tx.sourceRecord.createMany({ data: sources });
  else
    for (const row of sources)
      await tx.sourceRecord.update({
        where: { workspaceId: row.workspaceId },
        data: { snapshot: row.snapshot },
      });
  const accounts = data.accounts.map((a) => ({
    ...a,
    details: seal(a.details, [a.workspaceId, "account", a.id], secret),
  }));
  const entries = data.entries.map((t) => ({
    ...t,
    amountMinor: null,
    currency: null,
    details: seal(t.details, [t.workspaceId, "entry", t.id, t.accountId], secret),
  }));
  const conversations = data.conversations.map((c) => ({
    ...c,
    question: "sealed",
    reply: seal(c.reply, [c.workspaceId, "conversation", c.id], secret),
  }));
  const imports = data.imports.map(({ original, ...b }) => ({
    ...b,
    payload: seal(b.payload, [b.workspaceId, "import", b.id], secret),
    ...(original ? { original: seal(original, [b.workspaceId, "statement", b.id], secret) } : {}),
  }));
  const documents = data.documents.map((d) => ({
    ...d,
    payload: seal(d.payload, [d.workspaceId, "document", d.id], secret),
  }));
  const plans = data.plans.map(({ workspaceId, revision, book }) => ({
    workspaceId,
    revision,
    payload: seal(book, [workspaceId, "planning", String(revision)], secret),
  }));
  const connectors = data.connectors.map(({ workspaceId, revision, book }) => ({
    workspaceId,
    revision,
    payload: seal(book, [workspaceId, "connectors", String(revision)], connectorKey(secret)),
  }));
  const portfolios = data.portfolios.map(({ workspaceId, revision, book }) => ({
    workspaceId,
    revision,
    payload: seal(book, [workspaceId, "portfolio", String(revision)], secret),
  }));
  if (restore) {
    await tx.planningBook.createMany({ data: plans });
    await tx.connectorBook.createMany({ data: connectors });
    await tx.portfolioBook.createMany({ data: portfolios });
    await tx.importBatch.createMany({ data: imports });
    await tx.account.createMany({ data: accounts });
    await tx.ledgerEntry.createMany({ data: entries });
    await tx.conversation.createMany({ data: conversations });
    await tx.vaultDocument.createMany({ data: documents });
  } else {
    for (const { workspaceId, payload } of plans)
      await tx.planningBook.update({ where: { workspaceId }, data: { payload } });
    for (const { workspaceId, payload } of connectors)
      await tx.connectorBook.update({ where: { workspaceId }, data: { payload } });
    for (const { workspaceId, payload } of portfolios)
      await tx.portfolioBook.update({ where: { workspaceId }, data: { payload } });
    const where = ({ workspaceId, id }: { workspaceId: string; id: string }) => ({
      workspaceId_id: { workspaceId, id },
    });
    for (const row of imports)
      await tx.importBatch.update({
        where: where(row),
        data: { payload: row.payload, original: row.original },
      });
    for (const row of accounts)
      await tx.account.update({ where: where(row), data: { details: row.details } });
    for (const row of entries)
      await tx.ledgerEntry.update({
        where: where(row),
        data: { details: row.details, amountMinor: null, currency: null },
      });
    for (const row of conversations)
      await tx.conversation.update({
        where: where(row),
        data: { question: "sealed", reply: row.reply },
      });
    for (const row of documents)
      await tx.vaultDocument.update({ where: where(row), data: { payload: row.payload } });
    await tx.session.deleteMany();
    await tx.recovery.deleteMany();
  }
  await installAuthority(tx, secret, true);
  const actual = await snapshot(tx, secret);
  // Normalize timestamps through the same wire format as the authenticated archive.
  if (!isDeepStrictEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(JSON.stringify(data))))
    throw new Error("Restore verification failed");
  return {
    users: actual.users.length,
    entries: actual.entries.length,
    documents: actual.documents.length,
    imports: actual.imports.length,
    portfolios: actual.portfolios.length,
    plans: actual.plans.length,
    connectors: actual.connectors.length,
    answers: actual.conversations.length,
  };
}

export async function backup(admin: PrismaClient) {
  const data = await admin.$transaction((tx) => snapshot(tx, key()), consistent);
  if (!data.users.length) throw new Error("Empty snapshot");
  for (const row of data.connectors) archiveOnly(row.book, Date.now());
  for (const plan of data.plans) {
    delete plan.book.inverse;
    delete plan.book.voidUndo;
  }
  return seal(data, ["backup", "v1"], key("BACKUP"));
}
// Offline pilot only. The still-available, quiescent source is the authority.
// The receiving process gets a separate challenge, never source DB credentials.
const roster = z.array(
  z.strictObject({
    id: z.uuid(),
    ownerId: z.uuid(),
    documents: z.array(z.uuid()),
    conversations: z.array(z.uuid()),
    originals: z.array(z.uuid()),
    statementLog: z.string().regex(/^[a-f0-9]{64}$/),
    policies: z.array(z.string().regex(/^[a-f0-9]{64}$/)),
    register: z.array(z.string().regex(/^[a-f0-9]{64}$/)),
    brokers: z.array(z.string().regex(/^[a-f0-9]{64}$/)).optional(),
    journal: z.array(z.string().regex(/^[a-f0-9]{64}$/)),
    goals: z.array(z.string()),
    reminders: z.array(z.string().regex(/^[a-f0-9]{64}$/)).optional(),
    budgets: z.array(z.string().regex(/^[a-f0-9]{64}$/)).optional(),
    cash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable(),
  }),
);
function scope(box: unknown, challenge: string) {
  return [
    "restore-roster",
    "v1",
    z.uuid().parse(challenge),
    createHash("sha256").update(JSON.stringify(box)).digest("hex"),
  ];
}
const policyDigest = (document: string) => createHash("sha256").update(document).digest("hex");
// Journal IDs survive corrections and category changes. A surviving ID alone
// cannot authorize the archived version of an edited record.
const recordDigest = (entry: unknown) =>
  createHash("sha256").update(JSON.stringify(entry)).digest("hex");
export async function recoveryRoster(source: PrismaClient, box: unknown, sourceKey = key()) {
  // Use one consistent source snapshot and never load statement files into the roster.
  const rows = await source.$transaction(async (tx) => {
    const workspaces = await tx.workspace.findMany({ select: { id: true, ownerId: true } });
    const select = { workspaceId: true, id: true };
    const documents = await tx.vaultDocument.findMany({ select });
    const conversations = await tx.conversation.findMany({ select });
    const originals = await tx.importBatch.findMany({
      select,
      where: { original: { not: Prisma.AnyNull } },
    });
    const plans = await tx.planningBook.findMany({
      select: { workspaceId: true, revision: true, payload: true },
    });
    return workspaces.map((row) => {
      const belongs = (record: { workspaceId: string }) => record.workspaceId === row.id;
      return {
        ...row,
        documents: documents.filter(belongs),
        conversations: conversations.filter(belongs),
        imports: originals.filter(belongs),
        planning: plans.find(belongs),
      };
    });
  }, consistent);
  const challenge = randomUUID();
  const list = rows.map((row) => {
    const book = row.planning
      ? planningSchema.parse(
          open(
            row.planning.payload,
            [row.id, "planning", String(row.planning.revision)],
            sourceKey,
          ),
        )
      : undefined;
    return {
      id: row.id,
      ownerId: row.ownerId,
      documents: row.documents.map((d) => d.id),
      conversations: row.conversations.map((d) => d.id),
      originals: row.imports.map((batch) => batch.id),
      statementLog: recordDigest(book?.statementEvents ?? []),
      policies: book?.policies.map((policy) => policyDigest(policy.document)) ?? [],
      register:
        book?.register?.map((row) =>
          createHash("sha256").update(JSON.stringify(row)).digest("hex"),
        ) ?? [],
      reminders: book?.reminders?.map(recordDigest) ?? [],
      budgets: book?.budgets?.map(recordDigest) ?? [],
      journal: book?.journal?.map(recordDigest) ?? [],
      brokers:
        book?.brokers?.map((row) =>
          createHash("sha256").update(JSON.stringify(row)).digest("hex"),
        ) ?? [],
      goals: book?.targets?.map((g) => g.category + "/" + g.reviewed) ?? [],
      cash: book?.cash
        ? createHash("sha256").update(JSON.stringify(book.cash)).digest("hex")
        : null,
    };
  });
  return { challenge, proof: seal(roster.parse(list), scope(box, challenge), key("BACKUP")) };
}
export async function restoreReconciled(
  admin: PrismaClient,
  box: unknown,
  backupKey: Buffer,
  proof: unknown,
  challenge: string,
) {
  const rows = roster.parse(open(proof, scope(box, challenge), backupKey));
  const live = new Map(rows.map((r) => [r.id, r]));
  const owners = new Set(rows.map((r) => r.ownerId));
  if (live.size !== rows.length || owners.size !== rows.length)
    throw Error("Conflicting recovery roster");
  const data = open<Snapshot>(box, ["backup", "v1"], backupKey);
  data.workspaces = data.workspaces.filter((w) => {
    const current = live.get(w.id);
    if (current ? current.ownerId !== w.ownerId : owners.has(w.ownerId))
      throw Error("Conflicting workspace ownership");
    return !!current;
  });
  data.users = data.users.filter((u) => owners.has(u.id));
  const survives = (r: { workspaceId: string }) => live.has(r.workspaceId);
  data.documents = data.documents.filter((d) => live.get(d.workspaceId)?.documents.includes(d.id));
  data.conversations = data.conversations.filter((d) =>
    live.get(d.workspaceId)?.conversations.includes(d.id),
  );
  data.accounts = data.accounts.filter(survives);
  data.entries = data.entries.filter(survives);
  data.sources = data.sources.filter(survives);
  data.imports = data.imports.filter(survives);
  for (const batch of data.imports) {
    if (!live.get(batch.workspaceId)?.originals.includes(batch.id)) batch.original = null;
  }
  data.plans = data.plans.filter(survives);
  // A pre-void archive must never silently bring invalid statement totals back.
  for (const workspace of data.workspaces) {
    const plan = data.plans.find((p) => p.workspaceId === workspace.id);
    if (live.get(workspace.id)!.statementLog !== recordDigest(plan?.book.statementEvents ?? []))
      throw Error("Statement decisions changed. Require a newer archive.");
  }
  for (const plan of data.plans) {
    const current = live.get(plan.workspaceId)!;
    const retained = current.policies;
    if (plan.book.brokers)
      plan.book.brokers = plan.book.brokers.filter((row) =>
        current.brokers?.includes(createHash("sha256").update(JSON.stringify(row)).digest("hex")),
      );
    if (plan.book.register)
      plan.book.register = plan.book.register.filter((row) =>
        current.register.includes(createHash("sha256").update(JSON.stringify(row)).digest("hex")),
      );
    const journal = new Set(current.journal);
    if (plan.book.journal)
      plan.book.journal = plan.book.journal.filter((row) => journal.has(recordDigest(row)));
    // Recovery never restores authority to undo a pre-restore change.
    delete plan.book.inverse;
    delete plan.book.voidUndo;
    if (plan.book.reminders)
      plan.book.reminders = plan.book.reminders.filter((row) =>
        current.reminders?.includes(recordDigest(row)),
      );
    if (plan.book.budgets)
      plan.book.budgets = plan.book.budgets.filter((row) =>
        current.budgets?.includes(recordDigest(row)),
      );
    if (plan.book.targets)
      plan.book.targets = plan.book.targets.filter((g) =>
        current.goals.includes(g.category + "/" + g.reviewed),
      );
    if (
      plan.book.cash &&
      createHash("sha256").update(JSON.stringify(plan.book.cash)).digest("hex") !== current.cash
    )
      delete plan.book.cash;
    plan.book.policies = plan.book.policies.filter((policy) =>
      retained.includes(policyDigest(policy.document)),
    );
  }
  data.portfolios = data.portfolios.filter(survives);
  data.connectors = data.connectors.filter(survives);
  for (const row of data.connectors) archiveOnly(row.book, Date.now());
  return admin.$transaction((tx) => write(tx, data, key(), true), consistent);
}
export async function restore(admin: PrismaClient, box: unknown, backupKey = key("BACKUP")) {
  const data = open<Snapshot>(box, ["backup", "v1"], backupKey);
  data.imports ??= [];
  data.portfolios ??= [];
  data.plans ??= [];
  data.connectors ??= [];
  for (const plan of data.plans) {
    delete plan.book.inverse;
    delete plan.book.voidUndo;
  }
  for (const row of data.connectors) archiveOnly(row.book, Date.now());
  return admin.$transaction((tx) => write(tx, data, key(), true), consistent);
}

export async function reencrypt(admin: PrismaClient, rotate: boolean) {
  const destination = rotate ? key("NEXT") : key();
  return admin.$transaction(async (tx) => {
    await tx.$executeRaw`LOCK TABLE "User","Workspace","Account","LedgerEntry","SourceRecord","Conversation","VaultDocument","ImportBatch","PortfolioBook","PlanningBook","ConnectorBook" IN SHARE ROW EXCLUSIVE MODE`;
    const data = await snapshot(tx, key(), !rotate);
    return write(tx, data, destination, false);
  }, consistent);
}
export async function exportAccount(admin: PrismaClient, username: string, workspaceId: string) {
  return admin.$transaction(async (tx) => {
    const data = await snapshot(tx, key(), false, workspaceId);
    if (
      !workspaceId ||
      data.users.length !== 1 ||
      data.users[0]?.username !== username ||
      data.workspaces[0]?.id !== workspaceId
    )
      throw Error("Invalid export target");
    for (const c of data.connectors) archiveOnly(c.book, Date.now());
    return seal(data, ["account-export", "v1"], key("EXPORT"));
  }, consistent);
}
