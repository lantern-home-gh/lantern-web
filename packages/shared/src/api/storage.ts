// storage.ts: storage usage on the wire: GET /api/v1/storage, what Lantern keeps on disk, how full the disk is, and what
// uploaded photos take of their limit, against the household's warning threshold, and how their move to a bucket stands.

import * as z from "zod";
import { PHOTO_SOURCES } from "./photos";

/** The thresholds Settings → Storage offers, in percent used; the household's default is 90. */
export const STORAGE_WARNING_CHOICES = [70, 80, 90, 95] as const;

/** A count of files and their bytes together. */
const filesSchema = z.object({ count: z.int().min(0), bytes: z.int().min(0) });

export const storageUsageSchema = z.object({
  /** The photos the household keeps, by source (recipe photos too), only sources that have any. */
  photos: z.array(filesSchema.extend({ source: z.enum([...PHOTO_SOURCES, "recipe", "picture"]) })),
  backups: filesSchema,
  /** The disk the data directory is on; null when it can't be read, and always on a hosted household (HOST-1). */
  disk: z
    .object({
      freeBytes: z.int().min(0),
      totalBytes: z.int().min(0),
      /** The share in use, in whole percent, rounded down. */
      usedPercent: z.int().min(0).max(100),
    })
    .nullable(),
  /**
   * The limit on the photos people upload (HOST-1). Left out where there's none, and by a server from before 1.24.
   */
  limit: z
    .object({
      /** The most they may take. */
      totalBytes: z.int().min(0),
      /** What they take; past the limit when it was lowered since. */
      usedBytes: z.int().min(0),
      /** The share taken, in whole percent, rounded down, 100 at most. */
      usedPercent: z.int().min(0).max(100),
      /** Whether they're at or past the household's threshold. */
      warning: z.boolean(),
      /** What counts, which adds up to `usedBytes`. */
      uploads: z.object({
        /** Relatives' photos that were approved and kept in Lantern. */
        family: filesSchema,
        /** Relatives' photos waiting for an adult. */
        waiting: filesSchema,
        /** Recipes' photos people uploaded, not the ones that came with an imported recipe. */
        recipes: filesSchema,
        /** Members' pictures people uploaded, not the ones chosen from the library. */
        avatars: filesSchema,
      }),
    })
    .optional(),
  /**
   * The move of uploaded photos to the storage bucket (PHO-2). Left out where no bucket is set, and by a server from
   * before 1.25.
   */
  bucket: z
    .object({
      /** Uploaded photos still only on the server's disk. A new one waits a minute or two. */
      waiting: z.int().min(0),
      /** Why some of them still wait, by code, or null. A plain string, so a client can meet a newer server's. */
      error: z.string().nullable(),
    })
    .optional(),
  /** The household's threshold, in percent used, for the disk and the limit alike. */
  warningPercent: z.int(),
  /** Whether the disk is at or past the threshold; never while `disk` is null. The limit has its own. */
  warning: z.boolean(),
});

export type StorageUsage = z.infer<typeof storageUsageSchema>;

/** What a limit says, where there is one. */
export type StorageLimit = NonNullable<StorageUsage["limit"]>;
