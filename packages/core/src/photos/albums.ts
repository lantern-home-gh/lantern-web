// albums.ts: the household's photo albums, the Immich albums an admin chose: listed with Recently added first,
// each with how many photos it holds and its newest one as its cover.

import { RECENTLY_ADDED, mediaUrl, type Album } from "@app/shared";
import type { Db } from "../db";
import type { Prisma } from "../generated/prisma/client";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { LIBRARY_SOURCES, albumPhotosWhere } from "./scope";

/** The photos an album counts and takes its cover from: what everyone may see. */
const SHOWN: Prisma.PhotoWhereInput = {
  source: { in: [...LIBRARY_SOURCES] },
  status: "ready",
  hidden: false,
  deletedAt: null,
};

/**
 * An album as the chips show it: its count of photos and its cover, the newest by the library's order.
 *
 * @param db - The database client.
 * @param album - Its id and name.
 * @param album.id - The album's id, or Recently added's.
 * @param album.name - Its name; Recently added's is empty.
 * @param album.immichAlbumId - The Immich album it shows, if it's one.
 * @returns The album.
 */
async function summarize(
  db: Db,
  album: { id: string; name: string; immichAlbumId?: string | null },
): Promise<Album> {
  const where = { ...SHOWN, ...albumPhotosWhere(album.id) };
  const [count, cover] = await Promise.all([
    db.photo.count({ where }),
    db.photo.findFirst({
      where,
      orderBy: [{ sortedAt: "desc" }, { id: "desc" }],
      select: { thumbKey: true },
    }),
  ]);
  return {
    id: album.id,
    name: album.name,
    kind: album.id === RECENTLY_ADDED ? "recent" : "album",
    count,
    coverUrl: cover === null ? null : mediaUrl(cover.thumbKey),
    shareable: album.immichAlbumId != null,
  };
}

/**
 * The albums, as the album chips show them: Recently added first, then the chosen albums by name. Everyone in the
 * household reads them, the contributor and a display too (APP-5); Lantern makes, fills, and shares none of its own,
 * since an album is an Immich album an admin chose (`linkImmichAlbum`).
 *
 * @param db - The database client.
 * @param principal - Anyone in the household, or a display (`household.read`).
 * @returns The albums.
 * @throws ForbiddenError for a principal outside the household.
 */
export async function listAlbums(db: Db, principal: Principal): Promise<Album[]> {
  authorize(principal, "household.read");
  const rows = await db.album.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, immichAlbumId: true },
  });
  rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return Promise.all([{ id: RECENTLY_ADDED, name: "" }, ...rows].map((row) => summarize(db, row)));
}
