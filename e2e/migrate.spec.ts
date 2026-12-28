// migrate.spec.ts: the runtime image's migrate role, from the backups it left in the app's data directory. The test
// stack runs it twice before starting the web role: on the empty database, then again, as at an upgrade.

import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

test("OPS-5: migrate skips the backup on an empty database and takes one before migrating an existing one", async () => {
  const dataDir = process.env.E2E_DATA_DIR;
  if (dataDir === undefined) {
    throw new Error("E2E_DATA_DIR is not set: run the E2E tests with scripts/check-in-docker.sh.");
  }
  const backups = join(dataDir, "backups");

  // One file from two runs: the first had nothing to back up. No leftover .partial file either, which would mean a
  // dump didn't finish.
  const files = await readdir(backups);
  expect(files).toEqual([expect.stringMatching(/^pre-migrate-\d{8}T\d{6}Z\.dump$/)]);

  // Custom-format archives start with this signature. A plain SQL dump wouldn't, and pg_restore can't read one.
  const dump = await readFile(join(backups, files[0] ?? ""));
  expect(dump.subarray(0, 5).toString("latin1")).toBe("PGDMP");
});
