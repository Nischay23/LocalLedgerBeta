import type { PrismaClient } from "@/generated/prisma/client";
import { credentials, digest, lockAccount } from "./auth";
import { z } from "zod";

export function target(username: unknown, workspace: unknown) {
  return {
    username: credentials.shape.username.parse(username),
    workspaceId: z.uuid().parse(workspace),
  };
}

// Offline maintenance only. Resolve both independently supplied identifiers again under lock.
export async function eraseAccount(
  admin: PrismaClient,
  subject: ReturnType<typeof target>,
  confirm: string,
) {
  const { username, workspaceId } = target(subject.username, subject.workspaceId);
  if (confirm !== "erase/" + workspaceId) throw Error("Confirmation required");
  return admin.$transaction(
    async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { username } });
      await lockAccount(tx, user.id);
      const where = { workspaceId };
      await tx.workspace.findFirstOrThrow({ where: { id: workspaceId, ownerId: user.id } });
      await tx.session.deleteMany({ where: { userId: user.id } });
      await tx.connectorBook.deleteMany({ where });
      await tx.planningBook.deleteMany({ where });
      await tx.portfolioBook.deleteMany({ where });
      await tx.importBatch.deleteMany({ where });
      await tx.vaultDocument.deleteMany({ where });
      await tx.conversation.deleteMany({ where });
      await tx.ledgerEntry.deleteMany({ where });
      await tx.account.deleteMany({ where });
      await tx.sourceRecord.deleteMany({ where });
      await tx.attempt.deleteMany({
        where: {
          OR: [
            { bucket: digest(username) },
            { bucket: "recovery:" + digest(username) },
            { bucket: { endsWith: ":" + workspaceId } },
          ],
        },
      });
      await tx.workspace.delete({ where: { id: workspaceId } });
      await tx.user.delete({ where: { id: user.id } });
    },
    { isolationLevel: "Serializable", timeout: 30000 },
  );
}
export async function retention(admin: PrismaClient) {
  const now = new Date();
  const expired = { expiresAt: { lte: now } };
  await admin.$transaction([
    admin.attempt.deleteMany({ where: expired }),
    admin.recovery.deleteMany({ where: expired }),
    admin.session.deleteMany({
      where: { OR: [expired, { lastSeenAt: { lte: new Date(now.getTime() - 600000) } }] },
    }),
  ]);
}
