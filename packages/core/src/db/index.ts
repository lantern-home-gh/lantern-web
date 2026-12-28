// index.ts: @app/core's database entry point: the Prisma client for PostgreSQL, through the node-postgres driver
// adapter. The mappers between Prisma's Date values and Temporal live next to it (dates.ts).

import { PrismaPg } from "@prisma/adapter-pg";
import { getDbPoolSize } from "../env";
import { PrismaClient, type Prisma } from "../generated/prisma/client";

/** The application's database client. */
export type Db = PrismaClient;

/** What runs queries inside `db.$transaction(async (tx) => ...)`, or the client itself outside one. */
export type Tx = Prisma.TransactionClient;

/**
 * Creates a database client with its own connection pool. Most code wants {@link getDb} instead.
 *
 * The pool holds up to `APP_DB_POOL_SIZE` connections (10 by default, node-postgres's own). A request holds one at a
 * time, keyed writes included, since their key is stored outside the handler's transaction
 * (docs/decisions/1340-keyed-writes-outside-a-transaction.md), so even a hosted household's pool of 2 or 3 serves its
 * requests, queueing them at worst. The web and worker processes each have one such pool, pg-boss's are sized the
 * same, and the change listener connects on its own (docs/decisions/1715-db-pool-size.md).
 *
 * @param connectionString - A `postgresql://` URL.
 * @returns A new client. It connects on first query; call `$disconnect()` to close its pool.
 * @throws Error if `APP_DB_POOL_SIZE` isn't a positive whole number.
 */
export function createDb(connectionString: string): Db {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, max: getDbPoolSize() }) });
}

/** The shared client's key on `globalThis`. `Symbol.for` gives every copy of this module the same symbol. */
const SHARED_DB = Symbol.for("@app/core/db");

/**
 * Where {@link getDb} keeps the shared client.
 *
 * NOTE: `globalThis` rather than a module variable, since Next.js bundles the API routes, the pages, and proxy.ts
 * separately. The built web server therefore holds a copy of this module for each, and a variable in it would give each
 * one a client and a pool of its own, up to three times the connections `APP_DB_POOL_SIZE` allows (#2062).
 */
const holder = globalThis as typeof globalThis & { [SHARED_DB]?: Db };

/**
 * Returns the process-wide database client, creating it from `DATABASE_URL` on first use.
 * Sharing one client keeps each process to a single connection pool, whichever of the web server's bundles asks first.
 *
 * @returns The shared client.
 * @throws Error if `DATABASE_URL` is not set.
 */
export function getDb(): Db {
  let shared = holder[SHARED_DB];
  if (shared === undefined) {
    const url = process.env.DATABASE_URL;
    if (url === undefined || url === "") {
      throw new Error("DATABASE_URL is not set; see .env.example.");
    }
    shared = createDb(url);
    holder[SHARED_DB] = shared;
  }
  return shared;
}

/**
 * Gives {@link getDb} its client where there is no `DATABASE_URL`: in the demo that runs in the browser, a client on
 * PGlite (`createPgliteDb` in pglite.ts). Call it before anything reads the database.
 *
 * @param db - The client every later `getDb()` in this process returns.
 */
export function setDb(db: Db): void {
  holder[SHARED_DB] = db;
}
