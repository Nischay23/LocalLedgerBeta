import { databaseUrl } from "./src/server/database-url";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    url: process.env.MIGRATION_DATABASE_URL
      ? databaseUrl(process.env.MIGRATION_DATABASE_URL, true)
      : "",
  },
});
