// databases.ts: names and connection URLs of the integration test databases, and how they're migrated.

import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import pg from "pg";

/** Prefix of every database the harness creates. Teardown drops all databases with it, and nothing else. */
export const TEST_DATABASE_PREFIX = "app_test_";

/** The migrated database each test file's database is copied from. */
export const TEMPLATE_DATABASE = `${TEST_DATABASE_PREFIX}template`;

const coreDir = join(import.meta.dirname, "..", "..", "packages", "core");

/**
 * Reads the admin connection the harness uses to create and drop test databases.
 *
 * @returns The URL from `TEST_DATABASE_URL`, pointing at any existing database on the test server.
 * @throws Error if `TEST_DATABASE_URL` is unset, with the command that provides it.
 */
export function adminUrl(): URL {
  const value = process.env.TEST_DATABASE_URL;
  if (value === undefined || value === "") {
    throw new Error(
      "Integration tests need Postgres: run them with scripts/check-in-docker.sh, or set TEST_DATABASE_URL.",
    );
  }
  return new URL(value);
}

/**
 * Builds the connection URL of another database on the same server.
 *
 * @param server - Any URL on the test server; its credentials and options are kept.
 * @param database - The database name.
 * @returns The URL, as a string.
 */
export function databaseUrl(server: URL, database: string): string {
  const url = new URL(server);
  url.pathname = `/${database}`;
  return url.toString();
}

/**
 * Names the database of one Vitest worker.
 *
 * @param poolId - Vitest's `VITEST_POOL_ID`: 1 to the number of workers, so concurrent test files never share it.
 * @returns The database name.
 * @throws Error if the ID is missing or not a number, so a name can never be built from arbitrary text.
 */
export function workerDatabase(poolId: string | undefined): string {
  if (poolId === undefined || !/^\d+$/.test(poolId)) {
    throw new Error(`Expected VITEST_POOL_ID to be a number, got ${String(poolId)}.`);
  }
  return `${TEST_DATABASE_PREFIX}${poolId}`;
}

/**
 * Runs a function with a single connection, then closes it.
 *
 * @param url - The connection URL.
 * @param run - Receives the connected client.
 * @returns What `run` returns.
 */
export async function withClient<T>(
  url: URL | string,
  run: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

/**
 * Applies every migration to a database with the Prisma CLI, as the production `migrate` role does.
 *
 * Side effects: writes the schema and Prisma's migration history into the database.
 *
 * @param url - Connection URL of the database to migrate.
 * @throws Error if `prisma migrate deploy` fails.
 */
export async function migrateDatabase(url: string): Promise<void> {
  await promisify(execFile)(
    join(coreDir, "node_modules", ".bin", "prisma"),
    ["migrate", "deploy"],
    {
      cwd: coreDir,
      env: { ...process.env, DATABASE_URL: url, CHECKPOINT_DISABLE: "1" },
    },
  );
}
