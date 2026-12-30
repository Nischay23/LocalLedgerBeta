import type { PrismaClient } from "@/generated/prisma/client";
import { isDeepStrictEqual } from "node:util";
import { connectorSchema } from "./connectors";
import { open, seal } from "./crypto";

// Offline operation. Stop writers until the web and worker key slots have both switched.
export async function rotateConnectors(admin: PrismaClient, active: Buffer, next: Buffer) {
  if (
    active.length !== 32 ||
    next.length !== 32 ||
    active.equals(next) ||
    next.every((b) => b === next[0])
  )
    throw Error("Independent keys required");
  await admin.$transaction(
    async (tx) => {
      await tx.$executeRaw`LOCK TABLE "ConnectorBook" IN ACCESS EXCLUSIVE MODE`;
      const rows = await tx.connectorBook.findMany();
      if (!rows.length) throw Error("No records for key verification");
      for (const row of rows) {
        const where = { workspaceId: row.workspaceId };
        const scope = [row.workspaceId, "connectors", String(row.revision)];
        const data = connectorSchema.parse(open(row.payload, scope, active));
        const payload = seal(data, scope, next);
        await tx.connectorBook.update({ where, data: { payload } });
        const stored = await tx.connectorBook.findUniqueOrThrow({ where });
        if (
          stored.revision !== row.revision ||
          stored.wakeAt?.getTime() !== row.wakeAt?.getTime() ||
          !isDeepStrictEqual(data, connectorSchema.parse(open(stored.payload, scope, next)))
        )
          throw Error("Verification failed");
      }
    },
    { timeout: 120000, isolationLevel: "Serializable" },
  );
}
