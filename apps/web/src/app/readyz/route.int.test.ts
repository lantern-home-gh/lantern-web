// route.int.test.ts: GET /readyz against this file's own migrated database: ready, then not ready once a migration
// is missing. The tests run in order and the second one changes the database.

import { getDb } from "@app/core";
import { afterAll, describe, expect, it } from "vitest";
import { GET } from "./route";

const db = getDb();

afterAll(async () => {
  await db.$disconnect();
});

describe("GET /readyz", () => {
  it("is ready when the database has every migration", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({
      ready: true,
      database: "ok",
      migrations: "ok",
      pendingMigrations: [],
    });
  });

  // A new image started before its `migrate` run finished must not take traffic.
  it("is not ready, and names the migration, when one is missing", async () => {
    const [latest] = await db.$queryRaw<{ migration_name: string }[]>`
      DELETE FROM _prisma_migrations
      WHERE migration_name = (SELECT max(migration_name) FROM _prisma_migrations)
      RETURNING migration_name`;

    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      ready: false,
      database: "ok",
      migrations: "pending",
      pendingMigrations: [latest?.migration_name],
    });
  });
});
