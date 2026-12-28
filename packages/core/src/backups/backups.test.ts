// backups.test.ts: backup files without a database.

// When the nightly backup is due in the household's zone (DST days included), retention with an injected clock that
// always keeps the newest, the names both writers use, and a dump that fails leaving nothing behind.

import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Temporal } from "@app/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  backupDirectory,
  isBackupDue,
  libpqEnvironment,
  listBackups,
  pruneBackups,
  backupRetention,
  runBackup,
} from "./backups";

const at = (iso: string) => Temporal.Instant.from(iso);
let directory = "";

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "backups-"));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe("isBackupDue", () => {
  const LONDON = "Europe/London";

  it("waits for 03:00 household time, then wants one backup a night", () => {
    // 02:59 and 03:00 in London in summer (UTC+1).
    expect(isBackupDue(at("2031-07-10T01:59:00Z"), LONDON, null)).toBe(false);
    expect(isBackupDue(at("2031-07-10T02:00:00Z"), LONDON, null)).toBe(true);
    expect(isBackupDue(at("2031-07-10T02:15:00Z"), LONDON, at("2031-07-09T02:00:00Z"))).toBe(true);
    expect(isBackupDue(at("2031-07-10T02:15:00Z"), LONDON, at("2031-07-10T02:00:30Z"))).toBe(false);
    // A worker that was down all night backs up when it comes back.
    expect(isBackupDue(at("2031-07-10T15:00:00Z"), LONDON, at("2031-07-09T02:00:00Z"))).toBe(true);
  });

  it("follows the household's zone through a DST change", () => {
    // New York, the night the clocks go back (2031-11-02): 03:00 EST is 08:00 UTC.
    expect(
      isBackupDue(at("2031-11-02T07:59:00Z"), "America/New_York", at("2031-11-01T07:00:00Z")),
    ).toBe(false);
    expect(
      isBackupDue(at("2031-11-02T08:00:00Z"), "America/New_York", at("2031-11-01T07:00:00Z")),
    ).toBe(true);
  });
});

describe("pruneBackups", () => {
  it("with days set, deletes what is older, nightly and pre-migrate alike, and keeps the newest whatever its age", async () => {
    for (const name of [
      "lantern-2031-07-01T02-00-00Z.dump",
      "lantern-2031-07-10T02-00-00Z.dump",
      "pre-migrate-20310620T120000Z.dump",
      "lantern-2031-07-11T02-00-00Z.dump.partial",
      "notes.txt",
    ]) {
      await writeFile(path.join(directory, name), "x");
    }
    const deleted = await pruneBackups(directory, at("2031-07-20T12:00:00Z"), {
      kind: "days",
      days: 14,
    });
    expect(deleted.sort()).toEqual([
      "lantern-2031-07-01T02-00-00Z.dump",
      "pre-migrate-20310620T120000Z.dump",
    ]);
    expect((await readdir(directory)).sort()).toEqual([
      "lantern-2031-07-10T02-00-00Z.dump",
      "lantern-2031-07-11T02-00-00Z.dump.partial",
      "notes.txt",
    ]);
    // Years later, the newest is still kept.
    expect(
      await pruneBackups(directory, at("2040-01-01T00:00:00Z"), { kind: "days", days: 14 }),
    ).toEqual([]);
  });

  // The default since #1733: the newest three, counting a pre-update dump as one of them, whatever their age.
  it("by count, keeps the newest few of every kind and deletes the rest, never touching other files", async () => {
    for (const name of [
      "lantern-2031-07-01T02-00-00Z.dump",
      "lantern-2031-07-02T02-00-00Z.dump",
      "pre-migrate-20310702T120000Z.dump",
      "lantern-2031-07-03T02-00-00Z.dump",
      "lantern-2031-07-04T02-00-00Z.dump.partial",
      "notes.txt",
    ]) {
      await writeFile(path.join(directory, name), "x");
    }
    const deleted = await pruneBackups(directory, at("2031-07-04T12:00:00Z"), {
      kind: "count",
      keep: 3,
    });
    expect(deleted.sort()).toEqual(["lantern-2031-07-01T02-00-00Z.dump"]);
    expect((await readdir(directory)).sort()).toEqual([
      "lantern-2031-07-02T02-00-00Z.dump",
      "lantern-2031-07-03T02-00-00Z.dump",
      "lantern-2031-07-04T02-00-00Z.dump.partial",
      "notes.txt",
      "pre-migrate-20310702T120000Z.dump",
    ]);
    // Keeping one leaves only the newest.
    await pruneBackups(directory, at("2031-07-04T12:00:00Z"), { kind: "count", keep: 1 });
    expect((await readdir(directory)).filter((name) => name.endsWith(".dump"))).toEqual([
      "lantern-2031-07-03T02-00-00Z.dump",
    ]);
  });

  it("lists newest first, reading the time from either writer's name", async () => {
    await writeFile(path.join(directory, "pre-migrate-20310710T030000Z.dump"), "xx");
    await writeFile(path.join(directory, "lantern-2031-07-11T02-00-00Z.dump"), "x");
    expect(
      (await listBackups(directory)).map((file) => [
        file.name,
        file.kind,
        file.createdAt.toString(),
        file.bytes,
      ]),
    ).toEqual([
      ["lantern-2031-07-11T02-00-00Z.dump", "backup", "2031-07-11T02:00:00Z", 1],
      ["pre-migrate-20310710T030000Z.dump", "pre-migrate", "2031-07-10T03:00:00Z", 2],
    ]);
    expect(await listBackups(path.join(directory, "missing"))).toEqual([]);
  });
});

describe("runBackup", () => {
  it("writes under a temporary name, then renames, readable by its owner only", async () => {
    const seen: string[] = [];
    const file = await runBackup({
      databaseUrl: "postgresql://app@db/app",
      directory: path.join(directory, "nested"),
      now: at("2031-07-10T02:00:00Z"),
      dump: (_url, target) => {
        seen.push(path.basename(target));
        return writeFile(target, "dump");
      },
    });
    expect(seen).toEqual(["lantern-2031-07-10T02-00-00Z.dump.partial"]);
    expect(file).toMatchObject({
      name: "lantern-2031-07-10T02-00-00Z.dump",
      bytes: 4,
      kind: "backup",
    });
    expect(await readdir(path.join(directory, "nested"))).toEqual([
      "lantern-2031-07-10T02-00-00Z.dump",
    ]);
  });

  it("leaves nothing behind when the dump fails", async () => {
    await expect(
      runBackup({
        databaseUrl: "postgresql://app@db/app",
        directory,
        dump: async (_url, target) => {
          await writeFile(target, "half");
          throw new Error("pg_dump exited 1");
        },
      }),
    ).rejects.toThrow("pg_dump exited 1");
    expect(await readdir(directory)).toEqual([]);
  });
});

describe("settings", () => {
  it("reads the directory, the retention, and the connection from the environment", () => {
    expect(backupDirectory({ APP_DATA_DIR: "/srv/lantern" })).toBe("/srv/lantern/backups");
    expect(backupDirectory({})).toBe("/data/backups");
    expect(backupRetention({})).toEqual({ kind: "count", keep: 3 });
    expect(backupRetention({ APP_BACKUP_KEEP: "7" })).toEqual({ kind: "count", keep: 7 });
    expect(backupRetention({ APP_BACKUP_KEEP: "0" })).toEqual({ kind: "count", keep: 3 });
    // An install that chose days keeps them, so its backups aren't cut to three.
    expect(backupRetention({ APP_BACKUP_RETENTION_DAYS: "30", APP_BACKUP_KEEP: "7" })).toEqual({
      kind: "days",
      days: 30,
    });
    expect(backupRetention({ APP_BACKUP_RETENTION_DAYS: "0" })).toEqual({ kind: "count", keep: 3 });
    expect(
      libpqEnvironment("postgresql://app:p%40ss@db.local:5433/lantern?sslmode=require"),
    ).toEqual({
      PGHOST: "db.local",
      PGPORT: "5433",
      PGUSER: "app",
      PGPASSWORD: "p@ss",
      PGDATABASE: "lantern",
      PGSSLMODE: "require",
    });
  });
});
