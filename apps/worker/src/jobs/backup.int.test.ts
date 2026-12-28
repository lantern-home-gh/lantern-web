// backup.int.test.ts: the restore test (the M1 Definition of Done): the backup job itself dumps a database holding the
// demo household, pg_restore loads the file into a fresh database, and the copy has the same rows.

// It needs pg_dump and pg_restore, which the test image has (docker/Dockerfile, test stage); CI runs it on every pull
// request.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createAuth,
  createDb,
  createLogger,
  getDb,
  libpqEnvironment,
  seedDemo,
  type Db,
} from "@app/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { backupNowJob } from "./backup";

const db = getDb();
const sourceUrl = process.env.DATABASE_URL ?? "";
const restoredName = `${new URL(sourceUrl).pathname.slice(1)}_restored`;
const restoredUrl = Object.assign(new URL(sourceUrl), { pathname: `/${restoredName}` }).href;
let dataDir = "";
let restored: Db | undefined;

/**
 * Runs pg_restore into the fresh database.
 *
 * @param file - The dump.
 * @returns Resolves when pg_restore exits 0.
 * @throws Error with its message otherwise.
 */
function pgRestore(file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // pg_restore needs --dbname itself (PGDATABASE isn't enough); the name carries no secret, and the host, user,
    // and password stay in the environment.
    const child = spawn(
      "pg_restore",
      ["--no-owner", "--no-privileges", "--exit-on-error", `--dbname=${restoredName}`, file],
      {
        env: { ...process.env, ...libpqEnvironment(restoredUrl) },
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`pg_restore exited ${String(code)}: ${stderr.trim()}`));
    });
  });
}

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "data-"));
  process.env.APP_DATA_DIR = dataDir;
  const auth = createAuth(db, {
    APP_BASE_URL: "http://localhost:3000",
    APP_SECRET_KEY: process.env.APP_SECRET_KEY,
  });
  await seedDemo(db, { auth, logger: createLogger("backup-test") });
  await db.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${restoredName} WITH (FORCE)`);
  await db.$executeRawUnsafe(`CREATE DATABASE ${restoredName}`);
}, 60_000);

afterAll(async () => {
  await restored?.$disconnect();
  await db.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${restoredName} WITH (FORCE)`);
  await rm(dataDir, { recursive: true, force: true });
  await db.$disconnect();
});

describe("the backup job", () => {
  it("writes a dump that restores into a database with the same rows", async () => {
    await backupNowJob.run({}, createLogger("backup-test"));
    const files = await readdir(path.join(dataDir, "backups"));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^lantern-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.dump$/);

    await pgRestore(path.join(dataDir, "backups", files[0] ?? ""));
    restored = createDb(restoredUrl);
    const copy = restored;

    // Every table the household lives in, counted on both sides.
    for (const table of [
      "household",
      "member",
      "member_pin",
      "calendar",
      "event",
      "event_member",
      "user",
      "account",
      "audit_log",
    ]) {
      const count = async (client: Db) =>
        Number(
          (await client.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${table}"`))[0]
            ?.n ?? -1,
        );
      expect(await count(copy), table).toBe(await count(db));
    }
    // And a sample of the rows themselves.
    const names = async (client: Db) =>
      await client.member.findMany({
        orderBy: { name: "asc" },
        select: { name: true, role: true, birthday: true },
      });
    expect(await names(copy)).toEqual(await names(db));
    const events = async (client: Db) =>
      await client.event.findMany({
        orderBy: { id: "asc" },
        select: { id: true, title: true, startAt: true, rrule: true },
      });
    expect(await events(copy)).toEqual(await events(db));
    expect((await copy.household.findFirstOrThrow()).name).toBe(
      (await db.household.findFirstOrThrow()).name,
    );
  }, 60_000);
});
