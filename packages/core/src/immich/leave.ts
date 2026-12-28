// leave.ts: when an Immich photo leaves the library (once no linked album holds it), and the connection's row lock
// that keeps the sync from adding a photo while albums are unlinked or Immich is disconnected.

import type { Temporal } from "@app/shared";
import type { Tx } from "../db";
import { fromInstant } from "../db/dates";

/**
 * Locks the connection's row for the rest of the transaction.
 *
 * The sync adds each photo under a share lock, after checking its albums are still linked; unlinking an album and
 * disconnecting take the update lock before they take photos out. So a photo the sync adds is either committed before
 * they look for photos to take out, or added only once they have committed, when its albums are no longer linked.
 *
 * @param tx - The transaction.
 * @param mode - `share` to add photos, `update` to unlink albums or disconnect.
 * @returns The connection's id, or null while Immich isn't connected.
 */
export async function lockConnection(tx: Tx, mode: "share" | "update"): Promise<string | null> {
  const rows =
    mode === "share"
      ? await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM immich_server WHERE singleton FOR SHARE`
      : await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM immich_server WHERE singleton FOR UPDATE`;
  return rows[0]?.id ?? null;
}

/**
 * Takes out of the library, softly, every Immich photo no linked album holds: one removed from its albums in Immich,
 * trashed or deleted there, or whose albums were unlinked. The row stays, so a photo that comes back keeps whether it
 * was hidden (PHO-4); the purge removes a row 30 days on, except a hidden one's, which it keeps. Needs no connection to
 * Immich, so unlinking and disconnecting can call it while Immich is down.
 *
 * Side effects: sets `deleted_at` on those photos. The caller publishes the notice, and removes their files once the
 * transaction has committed (files can't roll back).
 *
 * @param tx - The transaction.
 * @param now - When they leave.
 * @returns The photos that left.
 */
export async function leaveUnlinkedPhotos(tx: Tx, now: Temporal.Instant): Promise<string[]> {
  const leaving = await tx.photo.findMany({
    where: {
      source: "immich",
      deletedAt: null,
      albums: { none: { album: { deletedAt: null, immichAlbumId: { not: null } } } },
    },
    select: { id: true },
  });
  const ids = leaving.map((photo) => photo.id);
  if (ids.length > 0) {
    await tx.photo.updateMany({
      where: { id: { in: ids } },
      data: { deletedAt: fromInstant(now) },
    });
  }
  return ids;
}
