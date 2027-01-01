// usage.ts: how much disk Lantern uses, for Settings → Storage and the admins' warning: its photos by source, its
// backups, and the data disk's free space or the limit on uploaded photos, against the household's threshold.

// Photos are measured by the bytes their rows record, not by walking photos/, so the check the app's top bar makes is
// one query however large the library grows. See docs/decisions/605-storage-usage.md.

import { statfs } from "node:fs/promises";
import type { StorageLimit, StorageUsage } from "@app/shared";
import { backupDirectory, listBackups } from "../backups/backups";
import type { Db } from "../db";
import { getBucket } from "../files/bucket-store";
import { moveStatus } from "../files/move-to-bucket";
import { getHouseholdSettings } from "../household/household";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { storageLimit, uploadedPhotos } from "./limit";

/** What one source's photos take. */
type PhotoUsage = StorageUsage["photos"][number];

/** A disk's size and the space left on it that Lantern may use, in bytes. */
export interface DiskSpace {
  readonly freeBytes: number;
  readonly totalBytes: number;
}

/** Reads the disk a directory is on; injectable so a test can stand in for a full disk. */
export type StatDisk = (directory: string) => Promise<DiskSpace>;

/** Where to look, and how. */
export interface StorageUsageOptions {
  /** The environment, for APP_DATA_DIR, APP_PLAN, APP_STORAGE_LIMIT_MB, and APP_S3_*; the process's own by default. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Reads the disk; `statfs` by default. */
  readonly statDisk?: StatDisk;
}

/**
 * The disk a directory is on, as `df` sees it for an unprivileged process: the blocks free to it (the filesystem's
 * reserve for root left out, since Lantern doesn't run as root) out of all of them.
 *
 * @param directory - Any directory on the disk.
 * @returns Its free and total bytes.
 * @throws Error when the directory can't be read, such as one that doesn't exist.
 */
export async function statDisk(directory: string): Promise<DiskSpace> {
  const stats = await statfs(directory);
  return { freeBytes: stats.bavail * stats.bsize, totalBytes: stats.blocks * stats.bsize };
}

/**
 * How much of a limit is used.
 *
 * @param totalBytes - The limit.
 * @param uploads - What counts, by kind.
 * @param warningPercent - The household's threshold.
 * @returns The limit as the wire carries it.
 */
function limitUsage(
  totalBytes: number,
  uploads: StorageLimit["uploads"],
  warningPercent: number,
): StorageLimit {
  const usedBytes = Object.values(uploads).reduce((sum, { bytes }) => sum + bytes, 0);
  const usedPercent = Math.min(100, Math.floor((100 * usedBytes) / totalBytes));
  return { totalBytes, usedBytes, usedPercent, warning: usedPercent >= warningPercent, uploads };
}

/**
 * How much disk Lantern uses. Photos are the ready ones with files here, neither deleted nor hidden, recipe photos among
 * them, each counted by the bytes its renditions take; a deleted photo's files stay until the purge, and only the
 * disk's free space shows them, while a hidden one's are deleted as it's hidden (#1209).
 *
 * A hosted household shares its server's disk with others, so the disk is never read for one (HOST-1): it has the limit
 * on uploaded photos instead. A self-hosted install that sets a limit has both.
 *
 * @param db - The database.
 * @param principal - Admins only.
 * @param options - The environment and the disk reader.
 * @returns The photos by source, the backups, the disk (null when it can't be read, or isn't the household's),
 *   the limit where there is one, whether either is past the household's threshold, and how the move to the storage
 *   bucket stands where one is set.
 * @throws ForbiddenError for anyone but an admin; Error when APP_STORAGE_LIMIT_MB isn't a size.
 */
export async function getStorageUsage(
  db: Db,
  principal: Principal,
  options: StorageUsageOptions = {},
): Promise<StorageUsage> {
  authorize(principal, "settings.manage");
  const env = options.env ?? process.env;
  const limitBytes = storageLimit(env);
  // Any plan, a mistyped one too, as storageLimit reads it.
  const hosted = (env.APP_PLAN ?? "") !== "";
  const [photos, backups, disk, settings, uploads, move] = await Promise.all([
    db.photo.groupBy({
      by: ["source"],
      where: {
        status: "ready",
        deletedAt: null,
        hidden: false,
        // A photo handed over to Immich keeps its size for as long as its files are here (immich/convert.ts).
        OR: [{ storage: "local" }, { storage: "immich", bytes: { not: null } }],
      },
      _count: { _all: true },
      _sum: { bytes: true },
      orderBy: { source: "asc" },
    }),
    listBackups(backupDirectory(env)),
    hosted ? null : (options.statDisk ?? statDisk)(env.APP_DATA_DIR ?? "/data").catch(() => null),
    getHouseholdSettings(db),
    limitBytes === null ? null : uploadedPhotos(db),
    getBucket(env) === null ? null : moveStatus(db),
  ]);
  const usedPercent =
    disk === null || disk.totalBytes <= 0
      ? null
      : Math.floor((100 * Math.max(0, disk.totalBytes - disk.freeBytes)) / disk.totalBytes);
  const bySource = new Map<PhotoUsage["source"], Omit<PhotoUsage, "source">>();
  for (const row of photos) {
    // A link preview's picture (LST-13) counts as a picture: an older phone app's schema refuses a source it doesn't
    // know, and with it the whole page.
    const source = row.source === "link" ? "picture" : row.source;
    const known = bySource.get(source) ?? { count: 0, bytes: 0 };
    bySource.set(source, {
      count: known.count + row._count._all,
      // Null only while none of them has a size yet, until the worker's start records it (backfillPhotoSizes).
      bytes: known.bytes + (row._sum.bytes ?? 0),
    });
  }
  return {
    photos: [...bySource].map(([source, files]) => ({ source, ...files })),
    backups: {
      count: backups.length,
      bytes: backups.reduce((sum, backup) => sum + backup.bytes, 0),
    },
    disk: disk === null || usedPercent === null ? null : { ...disk, usedPercent },
    ...(limitBytes === null || uploads === null
      ? {}
      : { limit: limitUsage(limitBytes, uploads, settings.storageWarningPercent) }),
    ...(move === null
      ? {}
      : {
          bucket: {
            waiting: move.waiting,
            // The reasons name the server's own settings, which a hosted household has no way to change.
            error: move.error === null ? null : hosted ? "move_failed" : move.error,
          },
        }),
    warningPercent: settings.storageWarningPercent,
    warning: usedPercent !== null && usedPercent >= settings.storageWarningPercent,
  };
}
