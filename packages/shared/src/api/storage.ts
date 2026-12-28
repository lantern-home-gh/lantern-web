// storage.ts: storage usage on the wire: GET /api/v1/storage, what Lantern keeps on disk and how full the disk is,
// against the household's warning threshold.

import * as z from "zod";
import { PHOTO_SOURCES } from "./photos";

/** The thresholds Settings → Storage offers, in percent of the data disk used; the household's default is 90. */
export const STORAGE_WARNING_CHOICES = [70, 80, 90, 95] as const;

/** A count of files and their bytes together. */
const filesSchema = z.object({ count: z.int().min(0), bytes: z.int().min(0) });

export const storageUsageSchema = z.object({
  /** The photos the household keeps, by source (recipe photos too), only sources that have any. */
  photos: z.array(filesSchema.extend({ source: z.enum([...PHOTO_SOURCES, "recipe", "picture"]) })),
  backups: filesSchema,
  /** The disk the data directory is on; null when it can't be read. */
  disk: z
    .object({
      freeBytes: z.int().min(0),
      totalBytes: z.int().min(0),
      /** The share in use, in whole percent, rounded down. */
      usedPercent: z.int().min(0).max(100),
    })
    .nullable(),
  /** The household's threshold, in percent of the disk used. */
  warningPercent: z.int(),
  /** Whether the disk is at or past the threshold; never while the disk can't be read. */
  warning: z.boolean(),
});

export type StorageUsage = z.infer<typeof storageUsageSchema>;
