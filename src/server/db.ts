import { privateMode, privateDatabase } from "./private";
import { databaseUrl } from "./database-url";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";

export type Transaction = Prisma.TransactionClient;

export function connect(url: string | undefined, admin: boolean | "sync" = false) {
  const options = privateMode()
    ? privateDatabase(admin)
    : { connectionString: databaseUrl(url, admin) };
  return new PrismaClient({
    adapter: new PrismaPg({ ...options, max: 5, connectionTimeoutMillis: 3000 }),
    log: [],
    errorFormat: "minimal",
  });
}

const state = globalThis as typeof globalThis & { jarvisDb?: PrismaClient };
export function database() {
  return (state.jarvisDb ??= connect(process.env.DATABASE_URL));
}

export async function assertIsolation(tx: Transaction) {
  const [row] = await tx.$queryRaw<{ ok: boolean }[]>`
    SELECT current_user = 'jarvis_app'
      AND row_security_active('"User"') AND row_security_active('"Session"')
      AND row_security_active('"Workspace"') AND row_security_active('"VaultDocument"')
      AND NOT has_table_privilege(current_user,'"SessionAuthority"','SELECT')
 AND NOT has_table_privilege(current_user,'"Recovery"','SELECT')
      AND row_security_active('"ImportBatch"') AND row_security_active('"Account"')
      AND row_security_active('"PortfolioBook"')
      AND row_security_active('"PlanningBook"')
      AND row_security_active('"ConnectorBook"')
      AND row_security_active('"LedgerEntry"')
      AND row_security_active('"SourceRecord"')
      AND row_security_active('"Conversation"')
      AND NOT has_table_privilege(current_user,'"User"','INSERT')
      AND NOT has_table_privilege(current_user,'"SourceRecord"','UPDATE')
      AS ok`;
  if (!row?.ok) throw new Error("Database isolation disabled");
}
