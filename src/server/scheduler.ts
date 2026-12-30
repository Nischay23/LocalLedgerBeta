import { connectorKey } from "./crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { advance, connectorSchema, wakeAt } from "./connectors";
import { open, seal } from "./crypto";

type Claim = { workspaceId: string; revision: number; payload: unknown; clock: Date };
// One short transaction per workspace. A crash releases the lock and rolls back the schedule.
export async function sweep(db: PrismaClient, limit = 50) {
  const result = { processed: 0, failed: 0, paused: 0, retrying: 0 };
  const rejected: string[] = [];
  for (let i = 0; i < limit; i++) {
    const outcome = await db.$transaction(async (tx) => {
      const [guard] = await tx.$queryRaw<
        { ok: boolean }[]
      >`SELECT current_user='jarvis_sync' AND row_security_active('"ConnectorBook"')
 AND NOT has_table_privilege(current_user,'"User"','SELECT')
 AND NOT has_table_privilege(current_user,'"PortfolioBook"','UPDATE') AS ok`;
      if (!guard?.ok) throw Error("Worker permissions");
      const [row] = await tx.$queryRaw<
        Claim[]
      >`SELECT "workspaceId",revision,payload,statement_timestamp() AS clock FROM "ConnectorBook"
 WHERE "wakeAt"<=statement_timestamp() AND "workspaceId" <> ALL(${rejected}::uuid[])
 ORDER BY "wakeAt","workspaceId" LIMIT 1 FOR UPDATE SKIP LOCKED`;
      if (!row) return null;
      const { workspaceId, revision } = row;
      let book;
      try {
        book = connectorSchema.parse(
          open(row.payload, [workspaceId, "connectors", String(revision)], connectorKey()),
        );
      } catch {
        rejected.push(workspaceId);
        return "failed";
      }
      const now = row.clock.getTime();
      advance(book, now, undefined, undefined, true);
      const next = revision + 1;
      const payload = seal(book, [workspaceId, "connectors", String(next)], connectorKey());
      const count =
        await tx.$executeRaw`UPDATE "ConnectorBook" SET "writerXid"=pg_current_xact_id()::text::bigint,revision=${next},payload=${JSON.stringify(payload)}::jsonb,"wakeAt"=${wakeAt(book)} WHERE "workspaceId"=${workspaceId}::uuid AND revision=${revision}`;
      if (count !== 1) throw Error("Claim lost");
      return Object.values(book.links)
        .filter((l) => l?.attempted === now && l.error)
        .map((l) => (l?.due === null ? "paused" : "retrying"));
    });
    if (!outcome) break;
    if (outcome === "failed") result.failed++;
    else {
      result.processed++;
      for (const state of outcome) result[state]++;
    }
  }
  return result;
}
