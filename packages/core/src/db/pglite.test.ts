// pglite.test.ts: Lantern's database on PGlite, as the browser demo runs it: the migrations, the demo seed, and
// transactions nested on one session.

import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAuth } from "../auth/auth";
import { publishChange } from "../changes/notify";
import { withIdempotency } from "../idempotency/idempotency";
import { seedDemo } from "../seed/seed";
import type { Db } from "./index";
import { applyMigrations, createPgliteDb, listenToChanges, type Migration } from "./pglite";

const MIGRATIONS = new URL("../../prisma/migrations/", import.meta.url);

/**
 * Every migration's SQL, read as the demo's build bundles them.
 *
 * @returns The migrations, in name order.
 */
function readMigrations(): Migration[] {
  return readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => ({
      name,
      sql: readFileSync(new URL(`${name}/migration.sql`, MIGRATIONS), "utf8"),
    }));
}

let pglite: PGlite;
let db: Db;
/** Where the seed writes its placeholder photos. */
const dataDir = mkdtempSync(join(tmpdir(), "lantern-pglite-"));

beforeAll(async () => {
  pglite = await PGlite.create();
  await applyMigrations(pglite, readMigrations());
  await pglite.exec("CREATE TABLE probe (n integer NOT NULL)");
  db = createPgliteDb(pglite);
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
  await pglite.close();
  rmSync(dataDir, { recursive: true, force: true });
});

/**
 * The probe table's numbers, emptying it for the next test.
 *
 * @returns The numbers written, in order.
 */
async function takeProbe(): Promise<number[]> {
  const rows = await pglite.query<{ n: number }>("SELECT n FROM probe ORDER BY n");
  await pglite.exec("DELETE FROM probe");
  return rows.rows.map((row) => row.n);
}

/**
 * Whether the session has a transaction open, which no test should leave behind.
 *
 * @returns True while one is open.
 */
async function transactionOpen(): Promise<boolean> {
  const rows = await pglite.query<{ id: string | null }>(
    "SELECT txid_current_if_assigned()::text AS id",
  );
  return rows.rows[0]?.id !== null;
}

describe("transactions on one session", () => {
  it("commits a transaction opened inside another with it", async () => {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO probe VALUES (1)`;
      await db.$transaction(async (inner) => {
        await inner.$executeRaw`INSERT INTO probe VALUES (2)`;
      });
      await tx.$executeRaw`INSERT INTO probe VALUES (3)`;
    });
    expect(await takeProbe()).toEqual([1, 2, 3]);
    expect(await transactionOpen()).toBe(false);
  });

  // A transaction that fails inside another: it rolls back, and the outer one goes on, as with two connections (until
  // #1340, an idempotent write whose handler failed while the key's transaction was open).
  it("keeps the outer transaction going when an inner one rolls back", async () => {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO probe VALUES (1)`;
      await expect(
        db.$transaction(async (inner) => {
          await inner.$executeRaw`INSERT INTO probe VALUES (2)`;
          throw new Error("the handler failed");
        }),
      ).rejects.toThrow("the handler failed");
      await tx.$executeRaw`INSERT INTO probe VALUES (3)`;
    });
    expect(await takeProbe()).toEqual([1, 3]);
    expect(await transactionOpen()).toBe(false);
  });

  // On its own connection, a failing query couldn't touch the open transaction; on one session, a bare failure would
  // abort it.
  it("keeps the open transaction going when a query outside it fails", async () => {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO probe VALUES (1)`;
      await expect(db.$executeRaw`INSERT INTO probe VALUES (NULL)`).rejects.toThrow();
      await tx.$executeRaw`INSERT INTO probe VALUES (2)`;
    });
    expect(await takeProbe()).toEqual([1, 2]);
  });

  it("rolls back an outer transaction as usual", async () => {
    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRaw`INSERT INTO probe VALUES (1)`;
        throw new Error("changed its mind");
      }),
    ).rejects.toThrow("changed its mind");
    expect(await takeProbe()).toEqual([]);
    expect(await transactionOpen()).toBe(false);
  });

  // The write that deadlocked in the spike, when the key's transaction stayed open while the handler ran its own; since
  // #1340 the key's row is stored outside any transaction, and the write still runs and replays.
  it("runs an idempotent write and replays it", async () => {
    const scope = {
      principalId: "user:probe",
      key: "7d0e0b5e-0f3c-4c4e-9d55-3f2b9a1c0e11",
      requestHash: "probe",
    };
    const run = async () => {
      await db.$transaction(async (tx) => {
        await tx.$executeRaw`INSERT INTO probe VALUES (1)`;
      });
      return { status: 201, contentType: "application/json", body: { ok: true } };
    };
    const first = await withIdempotency(db, scope, run);
    const again = await withIdempotency(db, scope, run);
    expect(first).toEqual({
      replayed: false,
      response: { status: 201, contentType: "application/json", body: { ok: true } },
    });
    expect(again.replayed).toBe(true);
    expect(await takeProbe()).toEqual([1]);
    expect(await transactionOpen()).toBe(false);
  });
});

describe("change notices on PGlite", () => {
  // The demo's change stream: a write's notice reaches subscribers once its transaction commits, and not before.
  it("relays a committed write's notice, and none for a rollback", async () => {
    const listener = listenToChanges(pglite);
    await listener.ready;
    const heard: unknown[] = [];
    const unsubscribe = listener.subscribe({
      onChange: (notice) => heard.push(notice),
      onReset: () => undefined,
    });
    await db.$transaction(async (tx) => {
      await publishChange(tx, ["list_item"], ["0190f000-0000-7000-8000-000000000001"]);
    });
    await expect(
      db.$transaction(async (tx) => {
        await publishChange(tx, ["chore"]);
        throw new Error("rolled back");
      }),
    ).rejects.toThrow("rolled back");
    await pglite.query("SELECT 1");
    unsubscribe();
    expect(heard).toEqual([
      { entities: ["list_item"], ids: ["0190f000-0000-7000-8000-000000000001"] },
    ]);
  });
});

describe("the demo household on PGlite", () => {
  it("SITE-6: seeds as on PostgreSQL", async () => {
    const env = {
      APP_BASE_URL: "http://localhost:3000",
      APP_SECRET_KEY: "0123456789abcdef0123456789abcdef",
      APP_DATA_DIR: dataDir,
    };
    const result = await seedDemo(db, {
      auth: createAuth(db, env),
      env,
      logger: pino({ level: "silent" }),
    });
    expect(result.events).toBeGreaterThan(0);
    expect(await db.member.count()).toBe(5);
    expect(await db.chore.count()).toBeGreaterThan(0);
    expect(await db.listItem.count()).toBeGreaterThan(0);
    expect(await transactionOpen()).toBe(false);
  }, 60_000);
});
