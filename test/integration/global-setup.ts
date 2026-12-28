// global-setup.ts: Vitest global setup for integration tests. Builds the migrated template database once per run,
// and drops every test database afterwards.

import type pg from "pg";
import {
  TEMPLATE_DATABASE,
  TEST_DATABASE_PREFIX,
  adminUrl,
  databaseUrl,
  migrateDatabase,
  withClient,
} from "./databases.ts";

/**
 * Creates the template database and applies every migration to it with the Prisma CLI, as production does.
 *
 * Side effects: drops every `app_test_*` database on the server in `TEST_DATABASE_URL`, then creates the template.
 *
 * @returns The teardown, which drops the test databases.
 */
export default async function setup(): Promise<() => Promise<void>> {
  const admin = adminUrl();
  await withClient(admin, async (client) => {
    await dropTestDatabases(client);
    await client.query(`CREATE DATABASE ${TEMPLATE_DATABASE}`);
  });

  await migrateDatabase(databaseUrl(admin, TEMPLATE_DATABASE));

  // Postgres refuses to copy a database that has other connections. Disallowing connections to the template means a
  // stray one can't make test files fail at random.
  await withClient(admin, (client) =>
    client.query(
      `ALTER DATABASE ${TEMPLATE_DATABASE} WITH ALLOW_CONNECTIONS false IS_TEMPLATE true`,
    ),
  );

  return () => withClient(admin, dropTestDatabases);
}

/**
 * Drops every database the harness created, including ones left by an interrupted run.
 *
 * @param client - A connection to a database other than the ones being dropped.
 */
async function dropTestDatabases(client: pg.Client): Promise<void> {
  const { rows } = await client.query<{ datname: string }>(
    "SELECT datname FROM pg_database WHERE starts_with(datname, $1)",
    [TEST_DATABASE_PREFIX],
  );
  for (const { datname } of rows) {
    // A template can't be dropped until it's an ordinary database again. FORCE ends connections left by a crash.
    await client.query(`ALTER DATABASE "${datname}" WITH IS_TEMPLATE false`);
    await client.query(`DROP DATABASE "${datname}" WITH (FORCE)`);
  }
}
