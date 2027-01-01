// convert.ts: hands the photos stored here before the sync kept only a list over to Immich, and with them the avatars
// and other pictures that were copied from them. No file is deleted.

// SECURITY: once a row says `immich`, a later release deletes its files (#2169), so a row is only changed on proof that
// Immich has the picture. That a photo came from Immich isn't proof: uploads from before #653, and the demo's photos, say
// so too, with asset ids that were made up, and their files are the only copy. Whatever can't be proved stays a file
// (docs/decisions/2167-converting-stored-copies.md).

import { Temporal } from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { toInstant } from "../db/dates";
import { UnavailableError } from "../errors";
import { photoStore } from "../files/photos";
import { photoName, type FileStore } from "../files/store";
import type { Photo, Prisma } from "../generated/prisma/client";
import type { ImmichAsset, ImmichClient } from "../integrations/immich/client";
import type { Logger } from "../logger";
import { recordServerError } from "../reports/outbox";
import { lockConnection } from "./leave";
import { canShow } from "./listed";

/** The longest edge of an avatar someone uploaded. A copy is as large as the photo it was made from. */
const UPLOAD_EDGE = 1024;

/** When avatars could first be uploaded (#1977): every older picture is a copy. */
const FIRST_UPLOAD = Temporal.Instant.from("2026-12-01T00:00:00Z").epochMilliseconds;

/** The most photos Immich is asked for after one sync, so the next is never kept waiting. Large libraries take a day. */
const ASKED_PER_SYNC = 500;

/** How many it's asked for at once: as many as the client reads at once. */
const ASKED_AT_ONCE = 8;

/** What's read of a stored photo or picture. */
const STORED = {
  id: true,
  kind: true,
  sourceRef: true,
  sourceChecksum: true,
  displayKey: true,
  thumbKey: true,
  width: true,
  height: true,
  bytes: true,
  sortedAt: true,
  createdAt: true,
} as const satisfies Prisma.PhotoSelect;

type StoredPhoto = Pick<Photo, keyof typeof STORED>;

/** A stored photo Immich has, and what Immich says of it. */
type ListedPhoto = StoredPhoto & { readonly asset: ImmichAsset };

/** What the conversion needs to know of the sync it follows. */
interface ConvertOptions {
  /** The environment, for the photo directory. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** The sync's time. */
  readonly now: Temporal.Instant;
  readonly logger?: Logger;
}

/**
 * Makes the photos stored here Immich's to show, at the end of a sync that read every album: the ones that sync listed,
 * unchanged since they were stored, that Immich sends when it's asked for them. The pictures copied from them come
 * first, since a photo's stored size, which helps to find its copies, goes as it's handed over.
 *
 * A photo is compared with the pictures once, just before it's handed over. So a household with none left to hand over
 * costs each sync one query, however many pictures had no match.
 *
 * It never fails the sync. When the files can't be read, nothing is handed over, and the next sync tries again.
 *
 * Network calls: both pictures of up to {@link ASKED_PER_SYNC} photos, and a clip's first bytes. Side effects: reads
 * photo files; updates `photo` rows, with `photo` notices; a line in the log when it did something, and one with a
 * server error report when it couldn't.
 *
 * @param db - The database client.
 * @param client - The Immich client.
 * @param listed - The photos the sync listed in the chosen albums, by asset id.
 * @param options - The sync's environment, time, and logger.
 */
export async function convertStored(
  db: Db,
  client: ImmichClient,
  listed: ReadonlyMap<string, { readonly asset: ImmichAsset }>,
  options: ConvertOptions,
): Promise<void> {
  try {
    const stored = await db.photo.findMany({
      where: {
        source: "immich",
        storage: "local",
        status: "ready",
        hidden: false,
        deletedAt: null,
      },
      select: STORED,
    });
    const ready = stored.flatMap((photo): ListedPhoto[] => {
      const asset = listed.get(photo.sourceRef ?? "")?.asset;
      return asset !== undefined && isUnchanged(photo, asset) && canShow(asset, options.now)
        ? [{ ...photo, asset }]
        : [];
    });
    const sent = await sentOf(client, ready);
    if (sent.length === 0) return;
    const pictures = await namePictures(db, sent, options.env);
    const photos = await handOver(db, sent);
    if (pictures + photos === 0) return;
    const picturesKept = await db.photo.count({ where: { source: "picture", storage: "local" } });
    options.logger?.info(
      { photos, pictures, photosLeft: ready.length - photos, picturesKept },
      "Photos stored here are shown from Immich now. Pictures with no match, and uploaded ones, stay as files",
    );
  } catch (error) {
    options.logger?.error({ err: error }, "Couldn't hand the stored photos over to Immich");
    await recordServerError(() => db, error, "sync-immich");
  }
}

/**
 * Whether the file Immich has is the one a stored photo was made from. The checksum says so for a file Immich keeps
 * itself. In an external library it's only the path's, so a file changed since the photo was added may be another one.
 *
 * @param photo - The photo's row.
 * @param asset - The photo, as Immich lists it.
 * @returns True on proof; false for a row without a checksum, since Immich gives every asset one.
 */
function isUnchanged(photo: StoredPhoto, asset: ImmichAsset): boolean {
  return (
    photo.sourceChecksum === asset.checksum &&
    Temporal.Instant.compare(asset.fileChangedAt, toInstant(photo.createdAt)) <= 0
  );
}

/**
 * Asks Immich for stored photos, as a screen would. Being listed doesn't show that Immich still has one: after a disk
 * failed, or a backup without every file was restored, it lists photos it has lost, and the file here may be the only
 * one left.
 *
 * It starts anywhere, so that photos Immich never sends don't keep the rest from their turn, and stops at the first few
 * that all fail, since Immich is probably down and each would wait out its time.
 *
 * Network calls: as {@link convertStored}.
 *
 * @param client - The Immich client.
 * @param photos - The photos.
 * @returns Those it sent.
 */
async function sentOf(
  client: ImmichClient,
  photos: readonly ListedPhoto[],
): Promise<ListedPhoto[]> {
  const first = Math.floor(Math.random() * photos.length);
  const turn = [...photos.slice(first), ...photos.slice(0, first)].slice(0, ASKED_PER_SYNC);
  const sent: ListedPhoto[] = [];
  for (let at = 0; at < turn.length; at += ASKED_AT_ONCE) {
    const some = turn.slice(at, at + ASKED_AT_ONCE);
    const answers = await Promise.all(some.map(({ asset }) => isSent(client, asset)));
    if (!answers.includes(true)) break;
    sent.push(...some.filter((_, index) => answers[index] === true));
  }
  return sent;
}

/**
 * Whether Immich sends a photo now: its thumbnail and its large picture, and for a clip the clip too. Each is a file of
 * its own there, and a failing disk can take one and leave the others.
 *
 * @param client - The Immich client.
 * @param asset - The photo.
 * @returns False for any failure of Immich's.
 */
async function isSent(client: ImmichClient, asset: ImmichAsset): Promise<boolean> {
  try {
    // The small one first: most that are lost are lost whole.
    await client.openStill(asset.id, "thumbnail");
    await client.openStill(asset.id, "preview");
    if (asset.kind === "image") return true;
    const clip = await client.openClip(asset.id, { start: 0, end: 7 });
    if (clip.status === 416) return false;
    await clip.body.cancel();
    return true;
  } catch (error) {
    if (error instanceof UnavailableError) return false;
    throw error;
  }
}

/**
 * Makes each picture copied from one of these photos name it in Immich, as a picture chosen now does.
 *
 * @param db - The database client.
 * @param photos - The photos about to be handed over, which Immich has just sent, so a picture that shows never turns
 *   into one that doesn't.
 * @param env - The environment, for the photo directory.
 * @returns How many pictures were changed.
 */
async function namePictures(
  db: Db,
  photos: readonly ListedPhoto[],
  env: ConvertOptions["env"],
): Promise<number> {
  let named = 0;
  // `uploaded` is never the proof. A picture marked so is left alone whatever else its row says, and one that isn't
  // marked may be an upload all the same: the migration that added the column had to guess.
  const pictures = await db.photo.findMany({
    where: { source: "picture", storage: "local", uploaded: false },
    select: STORED,
  });
  const copies = pictures.filter(isCopy);
  const departed = await db.photo.findMany({
    where: {
      source: "immich",
      deletedAt: { not: null },
      bytes: { in: copies.flatMap(({ bytes }) => bytes ?? []) },
    },
    select: STORED,
  });
  const store = photoStore("local", env);
  for (const picture of copies) {
    for (const photo of photos) {
      const files = sharedFiles(picture, photo, departed);
      if (files.length === 0 || !(await areSame(store, picture, photo, files))) continue;
      named += await nameAsset(db, picture.id, photo);
      break;
    }
  }
  return named;
}

/**
 * Whether a picture is certainly a copy of some library photo, and not an avatar someone uploaded, whose file may be
 * the only one there is, even when Immich has the same picture. An upload's two times come from one reading of the
 * clock. Equal times say nothing, since a copy's can fall in the same millisecond.
 *
 * @param picture - The picture's row.
 * @returns True on proof.
 */
function isCopy(picture: StoredPhoto): boolean {
  return (
    picture.sortedAt.getTime() !== picture.createdAt.getTime() ||
    picture.createdAt.getTime() < FIRST_UPLOAD ||
    Math.max(picture.width ?? 0, picture.height ?? 0) > UPLOAD_EDGE
  );
}

/** A file of a photo, by the column with its key. */
type FileKey = "displayKey" | "thumbKey";

/**
 * Which of a photo's files a picture has too if it was copied from it, as far as their rows say. Copying took both files
 * byte for byte, so the files themselves are the proof, and the rows say which are worth reading:
 *
 * - a photo of the same size has the same two files;
 * - so does a clip's poster, but a clip's size counts its video too;
 * - a photo made larger for a larger screen (#664) has another display file and the same thumbnail. The row it had
 *   before, which left without its files, has the picture's size and the photo's checksum.
 *
 * @param picture - The picture.
 * @param photo - The photo.
 * @param departed - The rows of photos that left, with a picture's size in bytes.
 * @returns The files to compare; none when it can't be a copy.
 */
function sharedFiles(
  picture: StoredPhoto,
  photo: StoredPhoto,
  departed: readonly StoredPhoto[],
): readonly FileKey[] {
  const { width, height, bytes } = picture;
  if (bytes === null) return [];
  const isLike = (row: StoredPhoto) =>
    row.width === width &&
    row.height === height &&
    (row.kind === "video" ? (row.bytes ?? 0) >= bytes : row.bytes === bytes);
  if (isLike(photo)) return ["thumbKey", "displayKey"];
  const wasLike = departed.some(
    (row) =>
      row.sourceRef === photo.sourceRef &&
      row.sourceChecksum === photo.sourceChecksum &&
      isLike(row),
  );
  return wasLike ? ["thumbKey"] : [];
}

/**
 * Whether two photos' files are the same, byte for byte. Their sizes come first, which tells most apart without reading
 * either.
 *
 * @param store - Where the files are.
 * @param one - A photo.
 * @param other - Another.
 * @param files - Which files.
 * @returns True when each is the same; false when one isn't there.
 * @throws The disk's own error for a file that can't be read.
 */
async function areSame(
  store: FileStore,
  one: StoredPhoto,
  other: StoredPhoto,
  files: readonly FileKey[],
): Promise<boolean> {
  for (const key of files) {
    const [name, otherName] = [photoName(one[key]), photoName(other[key])];
    const size = (await store.stat(name))?.size;
    if (size === undefined || size !== (await store.stat(otherName))?.size) return false;
    const [bytes, otherBytes] = [await store.readWhole(name), await store.readWhole(otherName)];
    if (bytes === null || otherBytes === null || !Buffer.from(bytes).equals(otherBytes)) {
      return false;
    }
  }
  return true;
}

/**
 * Makes a stored picture one that names a photo in Immich. Its id, its address, and who uses it stay, and so does
 * `bytes`, for as long as its files do.
 *
 * @param db - The database client.
 * @param id - The picture.
 * @param photo - The photo it's a copy of.
 * @returns 1, or 0 when the picture is gone, or the photo left or was hidden meanwhile. Disconnecting takes
 *   every photo out, so this also keeps a picture from naming a photo of an Immich that another has replaced since.
 */
async function nameAsset(db: Db, id: string, photo: ListedPhoto): Promise<number> {
  const { asset } = photo;
  return db.$transaction(async (tx) => {
    if ((await lockConnection(tx, "share")) === null) return 0;
    const where = { id: photo.id, deletedAt: null, hidden: false };
    if ((await tx.photo.count({ where })) === 0) return 0;
    const { count } = await tx.photo.updateMany({
      where: { id, source: "picture", storage: "local" },
      data: {
        storage: "immich",
        sourceRef: asset.id,
        sourceChecksum: asset.checksum,
        width: asset.width,
        height: asset.height,
      },
    });
    return count;
  });
}

/**
 * Changes photos' rows to say that Immich has them, with the sizes Immich gives. Each row is checked again as it's
 * changed: one hidden, replaced, or taken out since it was read stays as it is. `bytes` stays for as long as the files
 * do, so Settings → Storage goes on counting what's on the disk, and `display_size` for the version before, which a
 * household can still go back to.
 *
 * Side effects: updates the `photo` rows; a `photo` notice.
 *
 * @param db - The database client.
 * @param photos - The photos.
 * @returns How many were changed.
 */
async function handOver(db: Db, photos: readonly ListedPhoto[]): Promise<number> {
  const values = photos.map(({ id, asset }) => ({
    id,
    ref: asset.id,
    checksum: asset.checksum,
    width: asset.width,
    height: asset.height,
  }));
  return db.$transaction(
    async (tx) => {
      // Disconnected since the listing: disconnecting took every photo out.
      if ((await lockConnection(tx, "share")) === null) return 0;
      const done = await tx.$queryRaw<{ id: string }[]>`
        UPDATE photo SET storage = 'immich', width = n."width", height = n."height", updated_at = now()
        FROM jsonb_to_recordset(${JSON.stringify(values)}::jsonb)
          AS n("id" uuid, "ref" text, "checksum" text, "width" int, "height" int)
        WHERE photo.id = n."id" AND source = 'immich' AND storage = 'local' AND status = 'ready' AND NOT hidden
          AND deleted_at IS NULL AND source_ref = n."ref" AND source_checksum = n."checksum"
        RETURNING photo.id`;
      if (done.length > 0) {
        await publishChange(
          tx,
          ["photo"],
          done.map((row) => row.id),
        );
      }
      return done.length;
    },
    // NOTE: past Prisma's 5-second default, which a slow disk could need, and would at every sync.
    { timeout: 60_000 },
  );
}
