// usage.int.test.ts: storage usage against a real database and data directory: photos summed by source, backups
// counted from the directory, the disk read, and the warning against the household's threshold.

// The disk is a stand-in, so a test can fill it to any share; one test reads the real one through statfs.

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mediaKey } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { ForbiddenError } from "../errors";
import type { Principal } from "../principal";
import { getStorageUsage, type DiskSpace } from "./usage";

const db = getDb();
const admin: Principal = {
  kind: "user",
  userId: "user-admin",
  memberId: "member-admin",
  role: "admin",
};
let dataDir = "";
let env: Record<string, string> = {};

// A disk of 1,000 bytes with `free` of them left.
const disk = (free: number) => (): Promise<DiskSpace> =>
  Promise.resolve({ freeBytes: free, totalBytes: 1000 });

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "storage-"));
  env = { APP_DATA_DIR: dataDir };
  await mkdir(path.join(dataDir, "backups"));
  await writeFile(
    path.join(dataDir, "backups", "lantern-2031-07-10T02-00-00Z.dump"),
    "x".repeat(40),
  );
  await writeFile(
    path.join(dataDir, "backups", "pre-migrate-20310711T120000Z.dump"),
    "x".repeat(2),
  );
  // A dump still being written isn't a backup yet.
  await writeFile(path.join(dataDir, "backups", "lantern-2031-07-12T02-00-00Z.dump.partial"), "x");
  let n = 0;
  const photo = (
    source: "immich" | "recipe",
    bytes: number | null,
    extra: {
      status?: "failed";
      deleted?: boolean;
      hidden?: boolean;
      storage?: "immich";
    } = {},
  ) => {
    n += 1;
    const id = `0190f3a0-0000-7000-8000-0000000006${String(n).padStart(2, "0")}`;
    return db.photo.create({
      data: {
        id,
        source,
        sourceRef: `asset-${String(n)}`,
        storage: extra.storage ?? "local",
        bytes,
        status: extra.status ?? "ready",
        hidden: extra.hidden ?? false,
        displayKey: mediaKey(id, "display", "webp"),
        thumbKey: mediaKey(id, "thumb", "webp"),
        deletedAt: extra.deleted === true ? new Date("2031-07-01T00:00:00Z") : null,
      },
    });
  };
  await photo("immich", 1000);
  await photo("immich", 2500);
  // Deleted and failed photos aren't the household's to keep, and hiding deleted a hidden one's files (#1209): none
  // counts.
  await photo("immich", 9000, { deleted: true });
  await photo("immich", null, { status: "failed" });
  await photo("immich", 7000, { hidden: true });
  // One Immich keeps takes nothing here, whatever size its row still has from when its file was here.
  await photo("immich", 5000, { storage: "immich" });
  await photo("recipe", 300);
  // A recipe photo stored before sizes were recorded counts, with nothing for its size until the worker's next start
  // reads its files (backfill.ts).
  await photo("recipe", null);
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await db.$disconnect();
});

describe("getStorageUsage", () => {
  it("PHO-6: is for admins only", async () => {
    const people: Principal[] = [
      { kind: "user", userId: "user-adult", memberId: "member-adult", role: "adult" },
      { kind: "user", userId: "user-child", memberId: "member-child", role: "child" },
      {
        kind: "user",
        userId: "user-contributor",
        memberId: "member-contributor",
        role: "contributor",
      },
      { kind: "device", deviceId: "display-1", permissions: { editEvents: true, editLists: true } },
    ];
    for (const principal of people) {
      await expect(getStorageUsage(db, principal, { env, statDisk: disk(500) })).rejects.toThrow(
        ForbiddenError,
      );
    }
  });

  it("PHO-6: sums the photos by source and the backups", async () => {
    const usage = await getStorageUsage(db, admin, { env, statDisk: disk(500) });
    expect(usage.photos).toEqual([
      { source: "immich", count: 2, bytes: 3500 },
      { source: "recipe", count: 2, bytes: 300 },
    ]);
    expect(usage.backups).toEqual({ count: 2, bytes: 42 });
    expect(usage.disk).toEqual({ freeBytes: 500, totalBytes: 1000, usedPercent: 50 });
  });

  it("PHO-6: warns once the disk is as full as the default threshold, 90%", async () => {
    const at = async (free: number) => getStorageUsage(db, admin, { env, statDisk: disk(free) });
    expect(await at(101)).toMatchObject({ warningPercent: 90, warning: false });
    // 89.9% used reads as 89%, so the page never shows 90% without the warning.
    expect((await at(101)).disk?.usedPercent).toBe(89);
    expect(await at(100)).toMatchObject({ warningPercent: 90, warning: true });
    expect(await at(0)).toMatchObject({ warning: true, disk: { usedPercent: 100 } });
  });

  it("PHO-6: follows the household's own threshold", async () => {
    await db.household.create({
      data: { name: "The Does", timezone: "UTC", settings: { storageWarningPercent: 70 } },
    });
    const usage = await getStorageUsage(db, admin, { env, statDisk: disk(250) });
    expect(usage).toMatchObject({ warningPercent: 70, warning: true });
  });

  it("PHO-6: never warns while the disk can't be read", async () => {
    const usage = await getStorageUsage(db, admin, {
      env,
      statDisk: () => Promise.reject(new Error("ENOENT")),
    });
    expect(usage).toMatchObject({ disk: null, warning: false });
    expect(usage.backups.count).toBe(2);
  });

  it("PHO-6: reads the real disk the data directory is on", async () => {
    const usage = await getStorageUsage(db, admin, { env });
    expect(usage.disk?.totalBytes).toBeGreaterThan(0);
    expect(usage.disk?.freeBytes).toBeLessThanOrEqual(usage.disk?.totalBytes ?? 0);
  });
});
