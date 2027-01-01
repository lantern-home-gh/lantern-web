// library.ts: the household's photo library: a page of it, newest first, and a photo hidden from it for good. Recipe
// photos are never in it.

import {
  RECENTLY_ADDED,
  type Photo,
  type PhotoOrder,
  type PhotoPatch,
  type PhotosResponse,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { toPhoto } from "../db/photos";
import { NotFoundError } from "../errors";
import { photoStore } from "../files/photos";
import { removeAfterCommit } from "../files/removals";
import { photoFolder } from "../files/store";
import type { Prisma } from "../generated/prisma/client";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { LIBRARY_SOURCES, albumPhotosWhere } from "./scope";

/**
 * A page of the library, newest first: by when each photo was taken, or, without a date, when it was added
 * (`sorted_at`), or with `order: "added"` by when it was added (`created_at`); then by id, so a page never splits a
 * tie differently from the next. The order picks the page as well as sorting it, so a photo taken long ago but added
 * today is on the first page by `added` however many photos were taken since.
 *
 * Which photos: the ready ones that aren't hidden, for everyone (a photo the sync couldn't render is seen by nobody, and
 * a hidden one has no files left to show; #1209). The contributor reads it as a display does (APP-5).
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display (`household.read`).
 * @param page - The page's size, the last photo of the page before it, an album to narrow it to, and its order.
 * @param page.after - The previous page's last photo; none for the first page.
 * @param page.limit - How many photos.
 * @param page.album - Only this album's photos, or Recently added's.
 * @param page.order - By when taken (the default) or when added.
 * @returns The photos, and where the next page starts.
 * @throws ForbiddenError for a principal outside the household; NotFoundError for an album that isn't live.
 */
export async function listPhotos(
  db: Db,
  principal: Principal,
  page: {
    readonly after?: string;
    readonly limit: number;
    readonly album?: string;
    readonly order?: PhotoOrder;
  },
): Promise<PhotosResponse> {
  authorize(principal, "household.read");
  if (page.album !== undefined && page.album !== RECENTLY_ADDED) {
    const album = await db.album.findFirst({ where: { id: page.album, deletedAt: null } });
    if (album === null) throw new NotFoundError("There is no such album.");
  }
  const where: Prisma.PhotoWhereInput = {
    ...(page.album === undefined ? {} : albumPhotosWhere(page.album)),
    source: { in: [...LIBRARY_SOURCES] },
    deletedAt: null,
    hidden: false,
    status: "ready",
  };
  // A cursor that is no longer in the library (deleted since) starts the page from the top rather than failing.
  const after =
    page.after === undefined
      ? null
      : await db.photo.findFirst({ where: { ...where, id: page.after }, select: { id: true } });
  const rows = await db.photo.findMany({
    where,
    orderBy: [
      page.order === "added" ? { createdAt: "desc" } : { sortedAt: "desc" },
      { id: "desc" },
    ],
    take: page.limit + 1,
    ...(after === null ? {} : { cursor: { id: after.id }, skip: 1 }),
  });
  const more = rows.length > page.limit;
  const photos = (more ? rows.slice(0, page.limit) : rows).map(toPhoto);
  return { photos, next: more ? (photos.at(-1)?.id ?? null) : null };
}

/**
 * A photo in the library that isn't deleted.
 *
 * @param db - The database client.
 * @param id - The photo.
 * @returns Its row.
 * @throws NotFoundError for a missing, deleted, or recipe photo.
 */
async function libraryPhoto(db: Db | Tx, id: string): Promise<Prisma.PhotoGetPayload<object>> {
  const row = await db.photo.findFirst({
    where: { id, source: { in: [...LIBRARY_SOURCES] }, deletedAt: null },
  });
  if (row === null) throw new NotFoundError("There is no such photo.");
  return row;
}

/**
 * Hides a photo for good (PHO-4): hiding is a delete's right (`records.delete`), since a hidden photo leaves every screen
 * as a deleted one does (docs/decisions/585-m6-permissions.md), and its files are deleted, so it can't be shown again
 * (docs/decisions/1209-hidden-photos-go.md). The row stays, hidden, so the sync never shows the photo again, even
 * once it leaves the library and comes back (the sync revives the same row). Nothing changes in Immich, and captions
 * come from there, so Lantern changes none. Hiding a hidden photo again changes nothing.
 *
 * Side effects: locks and updates the row, audits the hiding, publishes `photo` and `album` notices (an album's count
 * and cover change), and deletes `photos/<id>/` once the change has committed.
 *
 * @param db - The database client.
 * @param principal - Who hides it.
 * @param id - The photo.
 * @param patch - `hidden: true`, the only change there is.
 * @param env - The environment, for APP_DATA_DIR.
 * @returns The photo afterwards.
 * @throws NotFoundError for a missing, deleted, or recipe photo, including one the sync replaced while the hiding
 *   waited for its lock; ForbiddenError without the right.
 */
export async function updatePhoto(
  db: Db,
  principal: Principal,
  id: string,
  patch: PhotoPatch,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<Photo> {
  authorize(principal, "records.delete");
  const updated = await db.$transaction(async (tx) => {
    // Locked before it's read, inside the hiding's transaction: the sync gives a photo whose file changed in Immich a
    // new row under the old one's lock, deleting the old one softly. Read first and updated by id, a hide racing it
    // landed on the departing row and left the new one showing; now it waits for the swap, finds the row gone, and
    // answers 404, so the screen refetches and shows the new one to hide.
    await tx.$queryRaw`SELECT id FROM photo WHERE id = ${id}::uuid FOR UPDATE`;
    const row = await libraryPhoto(tx, id);
    const photo = await tx.photo.update({ where: { id }, data: { hidden: patch.hidden } });
    if (!row.hidden) {
      await recordAudit(tx, { principal, action: "photo.hide", entity: "photo", entityId: id });
    }
    await publishChange(tx, ["photo", "album"], [id]);
    return photo;
  });
  // A failure leaves the files to the nightly purge, which removes every hidden photo's, and to the bucket's
  // own clean-up (files/sweep-bucket.ts).
  await removeAfterCommit(db, "/api/v1/photos/:id", [
    () => photoStore(updated.storage, env).remove(photoFolder(id)),
  ]);
  return toPhoto(updated);
}
