// storage.test.ts: storage usage read across versions: a newer client reads a server from before the limit, and an older
// phone app, whose schema this file keeps a copy of, reads a hosted household's answer.

import { describe, expect, it } from "vitest";
import * as z from "zod";
import { storageUsageSchema } from "./storage";

/** What a server from before 1.24 answers. */
const OLDER = {
  photos: [{ source: "immich", count: 2, bytes: 3500 }],
  backups: { count: 1, bytes: 6 },
  disk: { freeBytes: 500, totalBytes: 1000, usedPercent: 50 },
  warningPercent: 90,
  warning: false,
};

/** The schema as 1.23's apps have it built in. */
const olderSchema = z.object({
  photos: z.array(
    z.object({
      count: z.int().min(0),
      bytes: z.int().min(0),
      source: z.enum(["immich", "upload", "linked", "recipe", "picture"]),
    }),
  ),
  backups: z.object({ count: z.int().min(0), bytes: z.int().min(0) }),
  disk: z
    .object({
      freeBytes: z.int().min(0),
      totalBytes: z.int().min(0),
      usedPercent: z.int().min(0).max(100),
    })
    .nullable(),
  warningPercent: z.int(),
  warning: z.boolean(),
});

describe("storageUsageSchema", () => {
  it("PHO-6: reads an older server's answer, which has no limit", () => {
    expect(storageUsageSchema.parse(OLDER)).toEqual(OLDER);
  });

  it("PHO-6: a hosted household's answer reads in an older app, as a disk it can't see", () => {
    const files = { count: 1, bytes: 250 };
    const answer = storageUsageSchema.parse({
      ...OLDER,
      disk: null,
      limit: {
        totalBytes: 1000,
        usedBytes: 1000,
        usedPercent: 100,
        warning: true,
        uploads: { family: files, waiting: files, recipes: files, avatars: files },
      },
    });
    expect(olderSchema.parse(answer)).toEqual({ ...OLDER, disk: null });
  });
});
