// albums.ts: choosing Immich albums: Immich's albums beside the linked ones, and linking or unlinking one, which makes,
// revives, or softly deletes the Lantern album that shows it.

import { MAX_ALBUM_NAME, nowInstant, type ImmichAlbumChoice } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { ConflictError, NotFoundError } from "../errors";
import { removePhotoFiles } from "../files/photos";
import { removeAfterCommit } from "../files/removals";
import type { ImmichAlbum, ImmichClient } from "../integrations/immich/client";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { storedImmichClient, type ImmichDependencies } from "./connection";
import { leaveUnlinkedPhotos } from "./leave";

/** The name of an album Immich has left unnamed, as Immich's own screens call it. */
const UNTITLED = "Untitled";

/**
 * The stored connection's client.
 *
 * @param db - The database client.
 * @param deps - The fetch and the secret.
 * @returns The client.
 * @throws ConflictError `immich_not_connected` while Immich isn't connected.
 */
async function connectedClient(db: Db, deps: ImmichDependencies): Promise<ImmichClient> {
  const client = await storedImmichClient(db, deps);
  if (client === null) throw new ConflictError("Immich isn't connected.", "immich_not_connected");
  return client;
}

/**
 * Locks the connection's row until the transaction ends, so links and unlinks run one at a time: two links of one
 * album at once make one Lantern album, and a disconnect between reading Immich's albums and linking one wins.
 *
 * @param tx - The transaction.
 * @returns Whether Immich is connected.
 */
async function lockConnection(tx: Tx): Promise<boolean> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "immich_server" WHERE "singleton" FOR UPDATE`;
  return locked.length > 0;
}

/**
 * A choice for one of Immich's albums.
 *
 * @param album - Immich's album.
 * @param albumId - The Lantern album showing it, or null.
 * @returns The choice.
 */
function choiceOf(album: ImmichAlbum, albumId: string | null): ImmichAlbumChoice {
  return { id: album.id, name: album.name, assetCount: album.assetCount, albumId, inImmich: true };
}

/**
 * The albums to choose from: every album the key can see, each with the Lantern album showing it, and the linked
 * albums it can no longer see (deleted in Immich, or no longer shared), so they can be unlinked; by name.
 *
 * Network calls: the server's albums.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param deps - The fetch and the secret.
 * @returns The choices.
 * @throws ForbiddenError for anyone but an admin; ConflictError `immich_not_connected`; UnavailableError with Immich's
 *   code when the server fails.
 */
export async function listImmichAlbums(
  db: Db,
  principal: Principal,
  deps: ImmichDependencies = {},
): Promise<ImmichAlbumChoice[]> {
  authorize(principal, "settings.manage");
  const client = await connectedClient(db, deps);
  const [remote, linked] = await Promise.all([
    client.albums(),
    db.album.findMany({
      where: { immichAlbumId: { not: null }, deletedAt: null },
      select: { id: true, name: true, immichAlbumId: true },
    }),
  ]);
  const byImmichId = new Map(linked.map((row) => [row.immichAlbumId, row]));
  const listed = new Set(remote.map((album) => album.id));
  const choices = [
    ...remote.map((album) => choiceOf(album, byImmichId.get(album.id)?.id ?? null)),
    ...linked.flatMap((row) =>
      row.immichAlbumId === null || listed.has(row.immichAlbumId)
        ? []
        : [
            {
              id: row.immichAlbumId,
              name: row.name,
              assetCount: null,
              albumId: row.id,
              inImmich: false,
            },
          ],
    ),
  ];
  return choices.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/**
 * A name for a newly linked album that no live album has, ignoring case, since the album chips must differ: Immich's
 * name (cut to fit), or with " (2)", " (3)", and so on after it. Immich lets two albums share a name.
 *
 * @param tx - The transaction.
 * @param wanted - Immich's name for the album.
 * @param except - An album whose own name doesn't count: the one being renamed, as the sync follows Immich (#684).
 * @returns The name.
 */
export async function freeAlbumName(tx: Tx, wanted: string, except?: string): Promise<string> {
  const base = wanted.trim() === "" ? UNTITLED : wanted.trim();
  const rows = await tx.album.findMany({
    where: { deletedAt: null, ...(except === undefined ? {} : { id: { not: except } }) },
    select: { name: true },
  });
  const taken = new Set(rows.map((row) => row.name.toLowerCase()));
  for (let copy = 1; ; copy += 1) {
    const suffix = copy === 1 ? "" : ` (${String(copy)})`;
    // By code point, as the column's length counts them, so an emoji is never cut in half.
    const name = `${Array.from(base)
      .slice(0, MAX_ALBUM_NAME - suffix.length)
      .join("")
      .trimEnd()}${suffix}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/**
 * Links an Immich album, repeatably: a Lantern album named from Immich shows it, made for it, or the one unlinked
 * before revived (with its old photo links, which the sync then brings up to date). Linking one already linked
 * changes nothing.
 *
 * Network calls: the server's albums, for the album's name. Side effects: inserts or revives the `album` row, brings
 * the sync forward to now, audits `immich.link`, and publishes `album` and `immich` notices.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param immichAlbumId - Immich's id for the album.
 * @param deps - The fetch and the secret.
 * @returns The album's choice, linked.
 * @throws ForbiddenError for anyone but an admin; ConflictError `immich_not_connected`; NotFoundError
 *   `immich_not_found` for an album the key can't see; UnavailableError with Immich's code when the server fails.
 */
export async function linkImmichAlbum(
  db: Db,
  principal: Principal,
  immichAlbumId: string,
  deps: ImmichDependencies = {},
): Promise<ImmichAlbumChoice> {
  authorize(principal, "settings.manage");
  const client = await connectedClient(db, deps);
  const found = (await client.albums()).find((album) => album.id === immichAlbumId);
  if (found === undefined) {
    throw new NotFoundError(
      "Immich has no such album, or the key can't see it.",
      "immich_not_found",
    );
  }
  return db.$transaction(async (tx) => {
    if (!(await lockConnection(tx))) {
      throw new ConflictError("Immich isn't connected.", "immich_not_connected");
    }
    const existing = await tx.album.findUnique({
      where: { immichAlbumId },
      select: { id: true, deletedAt: true },
    });
    if (existing?.deletedAt === null) return choiceOf(found, existing.id);
    const name = await freeAlbumName(tx, found.name);
    const album =
      existing === null
        ? await tx.album.create({ data: { name, immichAlbumId }, select: { id: true } })
        : await tx.album.update({
            where: { id: existing.id },
            data: { name, deletedAt: null },
            select: { id: true },
          });
    // The sync takes a linked album's photos at its next run, which a link brings forward.
    await tx.immichServer.update({
      where: { singleton: true },
      data: { nextSyncAt: fromInstant(nowInstant()) },
    });
    await recordAudit(tx, {
      principal,
      action: "immich.link",
      entity: "album",
      entityId: album.id,
      diff: { immichAlbumId, name },
    });
    await publishChange(tx, ["album", "immich"], [album.id]);
    return choiceOf(found, album.id);
  });
}

/**
 * Unlinks an Immich album, repeatably: the Lantern album showing it is deleted softly, and the purge removes it 30
 * days later. Its photos no other linked album holds leave the library at once, as disconnecting takes every photo
 * out, rather than at the next sync, which never comes while Immich is down (#1359). It needs no connection, so an
 * album can be unlinked while Immich is down or gone.
 *
 * Side effects: sets the album's `deleted_at` and those photos' (`leaveUnlinkedPhotos`), audits `immich.unlink`, and
 * publishes `album`, `immich`, and `photo` notices; then, once that has committed, removes the files of
 * those stored here.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param immichAlbumId - Immich's id for the album.
 * @param env - The environment, for the photo directory.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function unlinkImmichAlbum(
  db: Db,
  principal: Principal,
  immichAlbumId: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  authorize(principal, "settings.manage");
  const leaving = await db.$transaction(async (tx) => {
    // Locked first, so a sync adding a photo to this album either commits before its photos are taken out below, or
    // finds the album unlinked and adds nothing (leave.ts).
    await lockConnection(tx);
    const album = await tx.album.findUnique({
      where: { immichAlbumId },
      select: { id: true, deletedAt: true },
    });
    if (album?.deletedAt !== null) return [];
    const now = nowInstant();
    await tx.album.update({ where: { id: album.id }, data: { deletedAt: fromInstant(now) } });
    const left = await leaveUnlinkedPhotos(tx, now);
    await recordAudit(tx, {
      principal,
      action: "immich.unlink",
      entity: "album",
      entityId: album.id,
      diff: { immichAlbumId, photos: left.length },
    });
    await publishChange(tx, ["album", "immich", "photo"], [album.id, ...left]);
    return left;
  });
  // Once committed, since files can't roll back: a photo whose album is chosen again shows from Immich (PHO-1).
  await removeAfterCommit(
    db,
    "/api/v1/integrations/immich/albums/:id",
    leaving.map((photoId) => () => removePhotoFiles(photoId, env)),
  );
}
