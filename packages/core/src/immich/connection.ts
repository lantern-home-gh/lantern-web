// connection.ts: the household's Immich connection: tested and saved with its key encrypted, read back without the
// key, and removed; and a client for the stored connection, for the album chooser and the sync.

// The key is a secret like a password (anyone holding it can read its user's photos in Immich), so it is encrypted at
// rest and never leaves the server: not in a response, the audit log, a change notice, or the export.

import {
  immichErrorCodeSchema,
  nowInstant,
  type ImmichConnect,
  type ImmichConnectionView,
} from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import { decryptSecret, deriveKey, encryptSecret } from "../crypto";
import type { Db, Tx } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { NotFoundError, UnavailableError, ValidationFailedError } from "../errors";
import { removePhotoFiles } from "../files/photos";
import { removeAfterCommit } from "../files/removals";
import {
  createImmichClient,
  type ImmichClient,
  type ImmichVersion,
} from "../integrations/immich/client";
import { LiveGate } from "../integrations/immich/live";
import { authorize } from "../permissions";
import type { Principal } from "../principal";
import { leaveUnlinkedPhotos, lockConnection } from "./leave";
import { dropPictures } from "./pictures";

/** The key purpose for Immich API keys (crypto.ts derives a separate key per purpose from APP_SECRET_KEY). */
const KEY_PURPOSE = "immich-api-key";

/** What the Immich functions depend on; tests replace both. */
export interface ImmichDependencies {
  /** The fetch the client uses; tests pass `fakeImmich`'s. */
  readonly fetch?: typeof fetch;
  /** APP_SECRET_KEY, which the key's encryption comes from; the environment's by default. */
  readonly secret?: string;
}

/** The columns a connection is shown from: never the key. */
const VIEW_SELECT = {
  id: true,
  address: true,
  serverVersion: true,
  lastSyncedAt: true,
  errorCode: true,
  nextSyncAt: true,
  syncStartedAt: true,
  videos: true,
  skippedVideos: true,
  uploadsAlbumId: true,
} as const;

/** A connection row as {@link VIEW_SELECT} reads it. */
interface ViewRow {
  readonly address: string;
  readonly serverVersion: string;
  readonly lastSyncedAt: Date | null;
  readonly errorCode: string | null;
  readonly nextSyncAt: Date;
  readonly syncStartedAt: Date | null;
  readonly videos: boolean;
  readonly skippedVideos: number;
  readonly uploadsAlbumId: string | null;
}

/**
 * A connection as Settings shows it.
 *
 * @param row - The row, without its key.
 * @returns The connection.
 */
function toView(row: ViewRow): ImmichConnectionView {
  return {
    address: row.address,
    version: row.serverVersion,
    lastSyncedAt: row.lastSyncedAt === null ? null : toInstant(row.lastSyncedAt),
    errorCode: immichErrorCodeSchema.nullable().catch(null).parse(row.errorCode),
    // Due (the worker claims it within a minute) or under way: what Sync now's button waits on.
    syncing:
      row.syncStartedAt !== null ||
      toInstant(row.nextSyncAt).epochMilliseconds <= nowInstant().epochMilliseconds,
    videos: row.videos,
    skippedVideos: row.videos ? row.skippedVideos : 0,
    uploadsAlbumId: row.uploadsAlbumId,
  };
}

/**
 * Turns Short videos on or off (PHO-7) and brings the next sync forward, so clips come, or go, within a minute. Off,
 * the next sync lists photos alone, so the clips leave the library, as photos no chosen album holds do.
 *
 * Side effects: sets `immich_server.videos` and `next_sync_at`, audits `immich.videos`, and publishes an `immich`
 * notice.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param videos - Whether to show clips.
 * @returns The connection, syncing.
 * @throws ForbiddenError for anyone but an admin; NotFoundError while Immich isn't connected.
 */
export async function setImmichVideos(
  db: Db,
  principal: Principal,
  videos: boolean,
): Promise<ImmichConnectionView> {
  authorize(principal, "settings.manage");
  return db.$transaction(async (tx) => {
    if ((await lockConnection(tx, "update")) === null) {
      throw new NotFoundError("Immich isn't connected.");
    }
    const row = await tx.immichServer.update({
      where: { singleton: true },
      data: { videos, nextSyncAt: fromInstant(nowInstant()) },
      select: VIEW_SELECT,
    });
    await recordAudit(tx, {
      principal,
      action: "immich.videos",
      entity: "immich_server",
      entityId: row.id,
      diff: { videos },
    });
    await publishChange(tx, ["immich"]);
    return toView(row);
  });
}

/**
 * Chooses where approved uploads go (PHO-8): one of the chosen albums, which the sync brings them back from, or none.
 *
 * Side effects: sets `immich_server.uploads_album_id`, audits `immich.uploads_album`, and publishes an `immich` notice.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param albumId - The album: a live one from Immich; null for none.
 * @returns The connection.
 * @throws ForbiddenError for anyone but an admin; NotFoundError while Immich isn't connected;
 *   ValidationFailedError `not_chosen` for an album that isn't one of the chosen Immich albums.
 */
export async function setImmichUploadsAlbum(
  db: Db,
  principal: Principal,
  albumId: string | null,
): Promise<ImmichConnectionView> {
  authorize(principal, "settings.manage");
  return db.$transaction(async (tx) => {
    if ((await lockConnection(tx, "update")) === null) {
      throw new NotFoundError("Immich isn't connected.");
    }
    if (albumId !== null) {
      const album = await tx.album.findFirst({
        where: { id: albumId, deletedAt: null, immichAlbumId: { not: null } },
        select: { id: true },
      });
      if (album === null) {
        throw new ValidationFailedError("Choose one of the albums Lantern shows.", "not_chosen");
      }
    }
    const row = await tx.immichServer.update({
      where: { singleton: true },
      data: { uploadsAlbumId: albumId },
      select: VIEW_SELECT,
    });
    await recordAudit(tx, {
      principal,
      action: "immich.uploads_album",
      entity: "immich_server",
      entityId: row.id,
      diff: { uploadsAlbumId: albumId },
    });
    await publishChange(tx, ["immich"]);
    return toView(row);
  });
}

/**
 * Sync now (PHO-1): brings the next sync forward to now, as linking an album does, so the worker's next minute runs
 * it. A sync under way isn't doubled: its claim keeps a second off, and its end keeps this time, so the one asked for
 * follows it (`syncDueImmich`).
 *
 * Side effects: sets `immich_server.next_sync_at`, audits `immich.sync`, and publishes an `immich` notice.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @returns The connection, syncing.
 * @throws ForbiddenError for anyone but an admin; NotFoundError while Immich isn't connected.
 */
export async function syncImmichNow(db: Db, principal: Principal): Promise<ImmichConnectionView> {
  authorize(principal, "settings.manage");
  return db.$transaction(async (tx) => {
    if ((await lockConnection(tx, "update")) === null) {
      throw new NotFoundError("Immich isn't connected.");
    }
    const row = await tx.immichServer.update({
      where: { singleton: true },
      data: { nextSyncAt: fromInstant(nowInstant()) },
      select: VIEW_SELECT,
    });
    await recordAudit(tx, {
      principal,
      action: "immich.sync",
      entity: "immich_server",
      entityId: row.id,
    });
    await publishChange(tx, ["immich"]);
    return toView(row);
  });
}

/**
 * The connection, without its key.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @returns The connection, or null while Immich isn't connected.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function getImmichConnection(
  db: Db,
  principal: Principal,
): Promise<ImmichConnectionView | null> {
  authorize(principal, "settings.manage");
  const row = await db.immichServer.findUnique({
    where: { singleton: true },
    select: VIEW_SELECT,
  });
  return row === null ? null : toView(row);
}

/**
 * The stored key, decrypted, for a test against `address`, which must be on the stored address's origin.
 *
 * The key goes only to the server it was entered for: an address on another origin (scheme, host, or port) needs the
 * key entered again, so a request from an admin's session alone can't send it to a server of its choosing, and a move
 * from HTTPS to HTTP can't send it in the clear. A new path on the same origin, such as adding `/api`, keeps it.
 *
 * @param db - The database client.
 * @param key - The encryption key.
 * @param address - The address it is for.
 * @returns The key, or null for no connection, for another origin, or for a key encrypted under another
 *   APP_SECRET_KEY, which the admin then enters again.
 */
async function storedKey(db: Db, key: Buffer, address: string): Promise<string | null> {
  const row = await db.immichServer.findUnique({
    where: { singleton: true },
    select: { address: true, apiKeyEncrypted: true },
  });
  if (row === null || new URL(row.address).origin !== new URL(address).origin) return null;
  try {
    return decryptSecret(key, row.apiKeyEncrypted);
  } catch {
    return null;
  }
}

/**
 * Checks that a key may show pictures (`asset.view`), by asking for a photo's thumbnail, as saving the connection and
 * each sync do. A key without it lists every album and photo, so Lantern would look connected while each picture
 * failed. Each photo given is tried until one answers, since one whose file Immich lost fails by itself and says
 * nothing against the key.
 *
 * With none to ask for, as in a new Immich or one with only empty albums, it asks for a photo that doesn't exist:
 * Immich checks the key's permissions before it looks for the photo, so a 403 still refuses the key, and anything else
 * passes, since there is no picture to show yet.
 *
 * @param client - The client.
 * @param assetIds - A few photos Immich should have pictures of.
 * @throws UnavailableError `immich_unauthorized` for a key that may not; with photos, the last one's code when each
 *   failed. `immich_not_found` is no failure: the photo is trashed or its thumbnail isn't made yet, and the key was let
 *   through.
 */
export async function checkMayShowPictures(
  client: ImmichClient,
  assetIds: readonly string[],
): Promise<void> {
  let failed: UnavailableError | undefined;
  // A version 4 UUID, the form Immich's ids have, so its own validation lets it by.
  for (const id of assetIds.length === 0 ? [crypto.randomUUID()] : assetIds) {
    try {
      await client.openStill(id, "thumbnail");
      return;
    } catch (error) {
      if (!(error instanceof UnavailableError) || error.code === "immich_unauthorized") throw error;
      if (error.code === "immich_not_found") return;
      failed = error;
    }
  }
  if (assetIds.length > 0 && failed !== undefined) throw failed;
}

/**
 * Tests an address and a key against the server, then saves them over any connection there was. Linked albums stay
 * linked: a new key or address is usually for the same server.
 *
 * Network calls: the server's version, then its albums, the first call that needs the key, then a thumbnail
 * ({@link checkMayShowPictures}). Side effects: upserts the `immich_server` row with the key encrypted, its error
 * cleared and its sync due now; audits `immich.connect` with the address and version, never the key; publishes an
 * `immich` notice.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param input - The address, and the key; without one, the stored key is tested and kept, but only for an address on
 *   the stored one's origin.
 * @param deps - The fetch and the secret.
 * @returns The connection, without its key.
 * @throws ForbiddenError for anyone but an admin; ValidationFailedError `api_key_required` without a key to use
 *   (none given, and none stored for that origin), or with Immich's code (`immich_unauthorized`,
 *   `immich_unreachable`, ...) when the test fails.
 */
export async function connectImmich(
  db: Db,
  principal: Principal,
  input: ImmichConnect,
  deps: ImmichDependencies = {},
): Promise<ImmichConnectionView> {
  authorize(principal, "settings.manage");
  const address = input.address.replace(/\/+$/, "");
  const key = deriveKey(deps.secret ?? process.env.APP_SECRET_KEY ?? "", KEY_PURPOSE);
  const apiKey = input.apiKey ?? (await storedKey(db, key, address));
  if (apiKey === null) {
    throw new ValidationFailedError("Enter an API key from Immich.", "api_key_required");
  }
  // A gate of its own, so an admin trying again isn't refused by the pause after Immich didn't answer.
  const client = createImmichClient(
    { address, apiKey },
    { fetch: deps.fetch, gate: new LiveGate() },
  );
  let version: ImmichVersion;
  try {
    version = await client.version();
    const covers = (await client.albums()).flatMap((album) => album.thumbnailAssetId ?? []);
    await checkMayShowPictures(client, [...new Set(covers)].slice(0, 3));
  } catch (error) {
    // The address or key the admin entered is at fault, so it is a 422 with Immich's code rather than a 502.
    if (error instanceof UnavailableError) {
      throw new ValidationFailedError(error.message, error.code);
    }
    throw error;
  }
  const serverVersion = `${String(version.major)}.${String(version.minor)}.${String(version.patch)}`;
  const data = {
    address,
    apiKeyEncrypted: encryptSecret(key, apiKey),
    serverVersion,
    failures: 0,
    errorCode: null,
    nextSyncAt: fromInstant(nowInstant()),
  };
  return db.$transaction(async (tx) => {
    const row = await tx.immichServer.upsert({
      where: { singleton: true },
      // With the singleton in both, Prisma upserts with ON CONFLICT, so two first connections at once make one row.
      create: { ...data, singleton: true },
      update: data,
      select: VIEW_SELECT,
    });
    await recordAudit(tx, {
      principal,
      action: "immich.connect",
      entity: "immich_server",
      entityId: row.id,
      diff: { address, version: serverVersion, newKey: input.apiKey !== undefined },
    });
    await publishChange(tx, ["immich"], [row.id]);
    return toView(row);
  });
}

/**
 * A client for the stored connection, for the album chooser and the sync. Its key goes only to the stored address, the
 * one it was entered for.
 *
 * @param db - The database client, or a transaction.
 * @param deps - The fetch and the secret.
 * @returns The client, or null while Immich isn't connected or its key can't be decrypted (APP_SECRET_KEY changed
 *   since, so the admin enters the key again).
 */
export async function storedImmichClient(
  db: Db | Tx,
  deps: ImmichDependencies = {},
): Promise<ImmichClient | null> {
  const row = await db.immichServer.findUnique({
    where: { singleton: true },
    select: { address: true, apiKeyEncrypted: true },
  });
  if (row === null) return null;
  let apiKey: string;
  try {
    apiKey = decryptSecret(
      deriveKey(deps.secret ?? process.env.APP_SECRET_KEY ?? "", KEY_PURPOSE),
      row.apiKeyEncrypted,
    );
  } catch {
    return null;
  }
  return createImmichClient({ address: row.address, apiKey }, { fetch: deps.fetch });
}

/**
 * A client for the stored connection, for the sync.
 *
 * @param db - The database client.
 * @param deps - The fetch and the secret.
 * @returns The client, or null while Immich isn't connected.
 * @throws UnavailableError `immich_unauthorized` for a key encrypted under another APP_SECRET_KEY, which the admin
 *   then enters again.
 */
export async function connectedClient(
  db: Db,
  deps: ImmichDependencies = {},
): Promise<ImmichClient | null> {
  const row = await db.immichServer.findUnique({
    where: { singleton: true },
    select: { address: true, apiKeyEncrypted: true },
  });
  if (row === null) return null;
  const key = deriveKey(deps.secret ?? process.env.APP_SECRET_KEY ?? "", KEY_PURPOSE);
  let apiKey: string;
  try {
    apiKey = decryptSecret(key, row.apiKeyEncrypted);
  } catch {
    throw new UnavailableError("Enter the API key from Immich again.", "immich_unauthorized");
  }
  return createImmichClient({ address: row.address, apiKey }, { fetch: deps.fetch });
}

/**
 * Disconnects Immich, repeatably: the connection and its key are deleted, every linked album is unlinked, deleted
 * softly, so linking it again within 30 days revives it, and with them every Immich photo leaves the library, as no
 * sync will run to take them out. Avatars and other pictures that are Immich's stop showing until it's connected again.
 *
 * Side effects: deletes the `immich_server` row, sets `deleted_at` on the linked albums and the Immich photos, marks
 * Immich's pictures unavailable (`dropPictures`, with its notices), audits `immich.disconnect`, publishes `immich`,
 * `album`, and `photo` notices, and then removes the files of those photos that are stored here.
 *
 * @param db - The database client.
 * @param principal - Admins only (`settings.manage`).
 * @param env - The environment, for the photo directory.
 * @throws ForbiddenError for anyone but an admin.
 */
export async function disconnectImmich(
  db: Db,
  principal: Principal,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  authorize(principal, "settings.manage");
  const leaving = await db.$transaction(async (tx) => {
    // Locked first, so a sync adding a photo either finishes before this takes the photos out, or finds no connection.
    const id = await lockConnection(tx, "update");
    if (id === null) return [];
    const now = nowInstant();
    const unlinked = await tx.album.updateMany({
      where: { immichAlbumId: { not: null }, deletedAt: null },
      data: { deletedAt: fromInstant(now) },
    });
    const left = await leaveUnlinkedPhotos(tx, now);
    await dropPictures(tx);
    await tx.immichServer.delete({ where: { id } });
    await recordAudit(tx, {
      principal,
      action: "immich.disconnect",
      entity: "immich_server",
      entityId: id,
      diff: { albums: unlinked.count, photos: left.length },
    });
    await publishChange(tx, ["immich", "album", "photo"], [id]);
    return left;
  });
  // Once committed, since files can't roll back: a photo chosen again later shows from Immich (PHO-1).
  await removeAfterCommit(
    db,
    "/api/v1/integrations/immich",
    leaving.map((photoId) => () => removePhotoFiles(photoId, env)),
  );
}
