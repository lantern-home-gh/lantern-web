// backfill.ts: sizes for the photos stored before Lantern recorded them (imported recipe photos, older demo
// placeholders), read once from their files, so storage usage can keep summing rows.

import { stat } from "node:fs/promises";
import type { Db } from "../db";
import { resolvePhotoPath } from "../files/photos";

/** Rows read per page, walked by id, so a large library is never loaded at once. */
const PAGE = 200;

/**
 * Records the size of every ready, undeleted photo kept here that has none, from its two renditions on disk. Run at
 * each worker start; once a photo has a size it is never read again, so later runs find nothing to do.
 *
 * A rendition that isn't there counts as nothing, since it takes nothing, and its photo still gets a size, so a photo
 * whose files are gone isn't read again at every start. Any other error (the data directory unreadable) stops the run
 * before anything wrong is written; the next start finishes it.
 *
 * @param db - The database.
 * @param env - The environment, for APP_DATA_DIR.
 * @returns How many photos gained a size.
 * @throws Error when a file can't be read for any reason but its absence.
 *
 * Side effects: reads the photos' files; writes `photo.bytes`.
 */
export async function backfillPhotoSizes(
  db: Db,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<number> {
  let sized = 0;
  let after: string | undefined;
  for (;;) {
    const rows = await db.photo.findMany({
      where: {
        status: "ready",
        // One kept elsewhere has no files here, so it would be recorded as taking nothing.
        storage: "local",
        deletedAt: null,
        bytes: null,
        ...(after === undefined ? {} : { id: { gt: after } }),
      },
      select: { id: true, displayKey: true, thumbKey: true },
      orderBy: { id: "asc" },
      take: PAGE,
    });
    for (const row of rows) {
      let bytes = 0;
      for (const key of [row.displayKey, row.thumbKey]) bytes += await fileSize(key, env);
      // Only while it still has none: a size recorded meanwhile is the one to keep.
      const { count } = await db.photo.updateMany({
        where: { id: row.id, bytes: null },
        data: { bytes },
      });
      sized += count;
    }
    if (rows.length < PAGE) return sized;
    after = rows.at(-1)?.id;
  }
}

/**
 * A rendition's size, or 0 when it isn't there.
 *
 * @param key - Its media key.
 * @param env - The environment, for APP_DATA_DIR.
 * @returns Its bytes.
 * @throws Error for a key that doesn't parse, or a file that can't be read for any reason but its absence.
 */
async function fileSize(key: string, env: Readonly<Record<string, string | undefined>>) {
  try {
    return (await stat(resolvePhotoPath(key, env))).size;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw error;
  }
}
