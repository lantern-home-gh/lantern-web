// prisma7.config.ts: where the Prisma CLI finds the schema and migrations, and which database it migrates.

import { defineConfig } from "prisma/config";

export default defineConfig({
  // A folder: one .prisma file per module (SPEC Section 4.1).
  schema: "prisma/schema",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // Read lazily rather than with env(), which throws when the variable is unset: `prisma generate` needs no
    // database, and the commands that do report a missing URL themselves.
    url: process.env.DATABASE_URL,
    // A scratch database Prisma wipes and replays the migrations into, to compute the next one. Only
    // scripts/new-migration.sh sets it, pointing at the throwaway test stack.
    shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL,
  },
});
