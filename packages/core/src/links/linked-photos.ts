// linked-photos.ts: the photos of albums a linked household shares here: a row for each one its push lists, none of
// their pictures, photos leaving once unlisted, and the pictures chosen from them marked as they leave and come back.

// LNK-2 (docs/decisions/2168-linked-photos-live.md). A photo is one row for its link and its id there, whichever of the
// link's albums list it. The row outlives the listing: a photo listed again is the same row, so one an adult hid
// stays hidden, and the purge never takes a hidden one. Linked again, the same household is a new link with the same
// photos, so a new row starts hidden if any row with its id there is.

import { mediaKey, nowInstant, type Temporal } from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { removePhotoFiles } from "../files/photos";
import { removeAfterCommit } from "../files/removals";
import { Prisma } from "../generated/prisma/client";
import { uuidv7 } from "../ids";

/** A photo as a push lists it. */
export interface ListedPhoto {
  /** The other household's id for it. */
  readonly id: string;
  readonly caption: string | null;
  readonly takenAt: Temporal.Instant | null;
  readonly width: number | null;
  readonly height: number | null;
}

/**
 * Locks a link's row for the rest of the transaction. Whatever changes which of its photos are listed takes the update
 * lock, and choosing one as a picture the share lock, so no picture is made of a photo that is leaving, and unlinking
 * never finds a photo a push added meanwhile.
 *
 * @param tx - The transaction.
 * @param linkId - The link.
 * @param mode - `share` to make a picture, `update` to change what's listed or unlink.
 * @returns Whether there's still such a link.
 */
export async function lockLink(tx: Tx, linkId: string, mode: "share" | "update"): Promise<boolean> {
  // Not FOR UPDATE: a request's nonce and a photo refer to the link, and inserting either would wait for it.
  const rows =
    mode === "share"
      ? await tx.$queryRaw<unknown[]>`SELECT 1 FROM link WHERE id = ${linkId}::uuid FOR SHARE`
      : await tx.$queryRaw<unknown[]>`
          SELECT 1 FROM link WHERE id = ${linkId}::uuid FOR NO KEY UPDATE`;
  return rows.length > 0;
}

/**
 * Gives the link's copies, fetched before #2168 or by an older version since, their link and their id there, which a
 * listing knows them by. Before #1377 a photo in two albums was fetched twice, so one of them is taken, a hidden one
 * first, and the other leaves once the listing holds the first.
 *
 * Side effects: sets `link_id` and `source_ref` on those photos.
 *
 * @param tx - The transaction, holding the link's update lock. It calls this before it deletes any `linked_photo` row,
 *   the only thing that says which photo a copy is of.
 * @param linkId - The link.
 */
export async function claimPhotos(tx: Tx, linkId: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE photo SET link_id = ${linkId}::uuid, source_ref = found.ref
    FROM (
      SELECT DISTINCT ON (lp.remote_id) lp.remote_id::text AS ref, p.id
      FROM linked_photo lp JOIN album a ON a.id = lp.album_id JOIN photo p ON p.id = lp.photo_id
      WHERE a.link_id = ${linkId}::uuid AND p.link_id IS NULL AND NOT EXISTS (
        SELECT 1 FROM photo taken
        WHERE taken.source = 'linked' AND taken.link_id = ${linkId}::uuid AND taken.source_ref = lp.remote_id::text)
      ORDER BY lp.remote_id, p.hidden DESC
    ) found
    WHERE photo.id = found.id`;
}

/**
 * Makes a linked album hold exactly the photos a push lists. Each is ready at once, since its picture stays with the
 * other household: a new row, or the row it had, which comes back if it left, and takes the push's caption, date, and
 * size. A copy stored here becomes one the other household has. Its files stay until a later release (#2169).
 *
 * Side effects: writes `photo`, `linked_photo`, and `album_photo` rows. The caller then takes out what no album lists,
 * and publishes the notices.
 *
 * @param tx - The transaction, as for {@link claimPhotos}, which has run.
 * @param album - The linked album.
 * @param album.id - Its id.
 * @param album.linkId - Its link.
 * @param listed - The photos, by the other household's id for each.
 * @param now - The time.
 * @returns The photos that are new, came back, or changed.
 */
export async function keepListed(
  tx: Tx,
  album: { readonly id: string; readonly linkId: string },
  listed: ReadonlyMap<string, ListedPhoto>,
  now: Temporal.Instant,
): Promise<string[]> {
  const refs = [...listed.keys()];
  const rows = [...listed].map(([ref, { caption, takenAt, width, height }]) => {
    const id = uuidv7();
    // The address's form, as for any photo. What the other household sends is typed by its own bytes.
    const keys = { display: mediaKey(id, "display", "webp"), thumb: mediaKey(id, "thumb", "webp") };
    return { id, ref, ...keys, caption, taken: takenAt?.toString() ?? null, width, height };
  });
  // One statement for them all: a push lists up to 5,000. A row there already keeps its `hidden`, and a new one takes it
  // from any other link's row for the photo.
  const changed = await tx.$queryRaw<{ id: string }[]>`
    INSERT INTO photo AS p (id, source, storage, link_id, source_ref, display_key, thumb_key, caption, taken_at,
      sorted_at, width, height, hidden, updated_at)
    SELECT n.id, 'linked', 'linked', ${album.linkId}::uuid, n.ref, n.display, n.thumb, n.caption, n.taken,
      COALESCE(n.taken, ${fromInstant(now)}::timestamptz), n.width, n.height,
      n.ref IN (SELECT source_ref FROM photo WHERE source = 'linked' AND hidden AND source_ref IS NOT NULL), now()
    FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS n(id uuid, ref text, display text, thumb text,
      caption text, taken timestamptz, width int, height int)
    ON CONFLICT (link_id, source_ref) WHERE source = 'linked' DO UPDATE SET
      storage = 'linked', status = 'ready', error = NULL, bytes = NULL, display_size = NULL, deleted_at = NULL,
      caption = EXCLUDED.caption, taken_at = EXCLUDED.taken_at,
      sorted_at = COALESCE(EXCLUDED.taken_at, p.created_at), width = EXCLUDED.width, height = EXCLUDED.height,
      updated_at = now()
    WHERE (p.storage, p.deleted_at, p.caption, p.taken_at, p.width, p.height) IS DISTINCT FROM
      (EXCLUDED.storage, NULL::timestamptz, EXCLUDED.caption, EXCLUDED.taken_at, EXCLUDED.width, EXCLUDED.height)
    RETURNING p.id`;
  await tx.linkedPhoto.deleteMany({ where: { albumId: album.id, remoteId: { notIn: refs } } });
  await tx.$executeRaw`
    INSERT INTO linked_photo AS lp (id, album_id, remote_id, caption, taken_at, width, height, photo_id)
    SELECT uuidv7(), ${album.id}::uuid, p.source_ref::uuid, p.caption, p.taken_at, p.width, p.height, p.id
    FROM photo p
    WHERE p.source = 'linked' AND p.link_id = ${album.linkId}::uuid AND p.source_ref = ANY(${refs}::text[])
    ON CONFLICT (album_id, remote_id) DO UPDATE SET caption = EXCLUDED.caption, taken_at = EXCLUDED.taken_at,
      width = EXCLUDED.width, height = EXCLUDED.height, photo_id = EXCLUDED.photo_id
    WHERE (lp.caption, lp.taken_at, lp.width, lp.height, lp.photo_id) IS DISTINCT FROM
      (EXCLUDED.caption, EXCLUDED.taken_at, EXCLUDED.width, EXCLUDED.height, EXCLUDED.photo_id)`;
  await tx.$executeRaw`
    DELETE FROM album_photo ap WHERE ap.album_id = ${album.id}::uuid AND NOT EXISTS (
      SELECT 1 FROM linked_photo lp WHERE lp.album_id = ap.album_id AND lp.photo_id = ap.photo_id)`;
  await tx.$executeRaw`
    INSERT INTO album_photo (album_id, photo_id)
    SELECT album_id, photo_id FROM linked_photo WHERE album_id = ${album.id}::uuid AND photo_id IS NOT NULL
    ON CONFLICT DO NOTHING`;
  return changed.map((photo) => photo.id);
}

/**
 * Takes out of the library, softly, every linked photo no `linked_photo` row holds any more: one its album's push no
 * longer lists, or whose album was unshared or unlinked. Then marks the link's pictures: one chosen from such a photo
 * is unavailable, since the other household wouldn't send it any more, and one whose photo is listed again is back. A
 * picture is never deleted for that, as with Immich's (docs/decisions/2165-immich-picture-references.md).
 *
 * Side effects: sets `deleted_at` on those photos; writes the pictures' `status`, `error`, and `link_id`, and publishes
 * notices for everything that can show a picture when any changed. The caller publishes the photos' notice, and
 * removes the files of those stored here once the transaction has committed ({@link removeLeftPhotoFiles}), since files
 * can't roll back.
 *
 * @param tx - The transaction, holding the link's update lock.
 * @param linkId - The link.
 * @param now - When they leave.
 * @returns The photos that left.
 */
export async function leaveUnlistedPhotos(
  tx: Tx,
  linkId: string,
  now: Temporal.Instant = nowInstant(),
): Promise<string[]> {
  const leaving = await tx.photo.findMany({
    where: { source: "linked", deletedAt: null, linkedFrom: { none: {} } },
    select: { id: true },
  });
  const ids = leaving.map((photo) => photo.id);
  if (ids.length > 0) {
    await tx.photo.updateMany({
      where: { id: { in: ids } },
      data: { deletedAt: fromInstant(now) },
    });
  }
  const link = Prisma.sql`${linkId}::uuid`;
  // A picture whose link went (the households were unlinked) belongs to the next link that lists its photo.
  const marked = await tx.$executeRaw`
    UPDATE photo SET link_id = ${link}, updated_at = now(),
      status = (CASE WHEN m.listed THEN 'ready' ELSE 'failed' END)::photo_status,
      error = CASE WHEN m.listed THEN NULL ELSE 'unavailable' END
    FROM (
      SELECT pic.id, pic.status, EXISTS (
        SELECT 1 FROM photo p WHERE p.source = 'linked' AND p.link_id = ${link} AND p.source_ref = pic.source_ref
          AND p.deleted_at IS NULL) AS listed
      FROM photo pic
      WHERE pic.source = 'picture' AND pic.storage = 'linked' AND (pic.link_id = ${link} OR pic.link_id IS NULL)
    ) m
    WHERE photo.id = m.id AND m.listed <> (m.status = 'ready')`;
  // A request for a reward shows the reward's picture too.
  if (marked > 0) await publishChange(tx, ["member", "routine", "reward", "redemption"]);
  return ids;
}

/**
 * Removes the files of linked photos that left, of those fetched before #2168, once their removal has committed.
 *
 * @param db - The database client, for the report of a failure.
 * @param where - The route's pattern, for the same.
 * @param ids - The photos.
 *
 * Side effects: deletes `photos/<id>/` for each. One that fails is logged and reported, and its files stay until the
 *   purge takes the row, 30 days on.
 */
export async function removeLeftPhotoFiles(
  db: Db,
  where: string,
  ids: readonly string[],
): Promise<void> {
  await removeAfterCommit(
    db,
    where,
    ids.map((id) => () => removePhotoFiles(id)),
  );
}
