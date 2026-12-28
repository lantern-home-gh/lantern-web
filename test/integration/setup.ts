// setup.ts: runs before each integration test file.

// Gives the file a fresh database copied from the migrated template, and points DATABASE_URL at it, and a fresh data
// directory in APP_DATA_DIR, so files never see each other's data or photos.

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  TEMPLATE_DATABASE,
  adminUrl,
  databaseUrl,
  withClient,
  workerDatabase,
} from "./databases.ts";

// Files that run at the same time are in different workers, so the worker's pool ID makes the name unique. The
// previous file in this worker used the same name; FORCE ends any connections it left open.
const admin = adminUrl();
const database = workerDatabase(process.env.VITEST_POOL_ID);
await withClient(admin, async (client) => {
  await client.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await client.query(`CREATE DATABASE ${database} TEMPLATE ${TEMPLATE_DATABASE}`);
});
process.env.DATABASE_URL = databaseUrl(admin, database);
process.env.APP_DATA_DIR = await mkdtemp(path.join(tmpdir(), "lantern-int-"));
