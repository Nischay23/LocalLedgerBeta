import { installAuthority } from "./authority";
import { privateMode } from "./private";
import { seal } from "./crypto";
import { buildFreshRaw, rawDemoDataset } from "@/lib/demo";
import { loadDataset, type RawDataset } from "@/modules/finance/schema";
import type { PrismaClient } from "@/generated/prisma/client";
import { credentials, hashPassword } from "./auth";

export function emptyWorkspace(): RawDataset {
  return {
    datasetId: "personal",
    label: "SYNTHETIC DEMO DATA",
    accounts: [],
    sources: [],
    snapshots: [],
    transactions: [],
    obligations: [],
    goals: [],
    categories: [],
    plannedContributions: [],
    cardStatements: [],
    unresolvedDuplicates: [],
    settings: {
      protectedBuffer: { amount_minor: "0", currency: "INR" },
      settingsConfirmedAt: "2026-12-02T10:00:00+05:30",
      nextPaydayDate: "2027-01-01",
      upcomingWindowDays: 30,
      cardDueSoonDays: 7,
    },
  };
}

// Administrator process only. The HTTP role cannot create a user or a workspace.
export async function provision(
  admin: PrismaClient,
  input: unknown,
  raw: RawDataset = emptyWorkspace(),
) {
  const { username, password } = credentials.parse(input);
  loadDataset(raw);
  const passwordHash = await hashPassword(password);
  return admin.$transaction(async (tx) => {
    if (privateMode()) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(112233,11002)`;
      if (await tx.user.count()) throw Error("Private owner already provisioned");
    }
    await installAuthority(tx);
    const user = await tx.user.create({ data: { username, passwordHash } });
    const { id: workspaceId } = await tx.workspace.create({ data: { ownerId: user.id } });
    const { accounts, transactions, ...snapshot } = raw;
    await tx.sourceRecord.create({
      data: { workspaceId, snapshot: seal(snapshot, [workspaceId, "source"]) },
    });
    await tx.account.createMany({
      data: accounts.map(({ id, ...details }) => ({
        workspaceId,
        id,
        details: seal(details, [workspaceId, "account", id]),
      })),
    });
    await tx.ledgerEntry.createMany({
      data: transactions.map(({ id, accountId, amount, ...details }) => ({
        workspaceId,
        id,
        accountId,
        details: seal({ ...details, amount }, [workspaceId, "entry", id, accountId]),
      })),
    });
    return workspaceId;
  });
}

export async function seed(admin: PrismaClient, a: string | undefined, b: string | undefined) {
  if (privateMode()) throw Error("Seed disabled in private profile");
  const users = [
    credentials.parse({ username: "demo_alpha", password: a }),
    credentials.parse({ username: "demo_beta", password: b }),
  ];
  if (a === b) throw new Error("Use separate demo passwords");
  for (const user of users) {
    if (await admin.user.findUnique({ where: { username: user.username } })) continue;
    await provision(admin, user, user.username === "demo_alpha" ? rawDemoDataset : buildFreshRaw());
  }
}
