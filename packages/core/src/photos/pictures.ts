// pictures.ts: the pictures of avatars, routine steps, and rewards: made from library photos, which they outlive there
// and never show among, and avatars members upload, kept the same way.

import {
  mediaKey,
  mediaUrl,
  nowInstant,
  parseMediaKey,
  type Temporal,
  type UploadedPicture,
} from "@app/shared";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { AttemptLimiter } from "../devices/elevation";
import { ConflictError, ForbiddenError, ValidationFailedError } from "../errors";
import { discardPhotoFiles, photoStore, writePhotoFiles } from "../files/photos";
import { photoName } from "../files/store";
import type { Photo } from "../generated/prisma/client";
import { uuidv7 } from "../ids";
import type { makeRenditions } from "../images/process";
import { lockConnection } from "../immich/leave";
import { lockLink } from "../links/linked-photos";
import { BodyTooLargeError, readCappedBytes } from "../net/read-body";
import type { Principal } from "../principal";
import { refuseIfFull } from "../storage/limit";
import { LIBRARY_SOURCES } from "./scope";
import { PhotoStoreError, storePhoto, type StoredPhoto } from "./store";

/** The largest picture taken. The app shrinks a photo before sending it, so this is for files sent as they are. */
export const PICTURE_UPLOAD_LIMIT = 15 * 1024 * 1024;

/**
 * Pictures a login uploads an hour: plenty for trying a few, and a cap on a stuck client filling the disk with pictures
 * the purge would only remove a day later.
 */
export const pictureLimiter = new AttemptLimiter(20, 3600);

/** The square an uploaded picture's display rendition fits: an avatar is never shown large. */
const PICTURE_DISPLAY_SIZE = 1024;

/**
 * The picture a write names (PHO-1, Section 5), a `picture` photo of its own, so it outlives the photo leaving its
 * albums and never shows in the library, the albums, or the screensaver. A photo Immich has is named by its asset id,
 * and the picture shows for as long as Immich has it. One a linked household has is named too, and shows for as long as
 * that household shares it. One stored here has its renditions copied. A picture already made is used as it is, so a
 * write keeping its picture makes nothing.
 *
 * The picture is made before the caller's own write, files first and then its row, as a recipe's photo is stored: a
 * write that then fails leaves a picture nothing uses, which the purge removes after a day. It isn't an upload, even
 * of a relative's photo, so it doesn't count toward the storage limit, which never stops the write. The caller
 * authorizes first.
 *
 * Side effects: for a library photo, inserts the `picture` row, and writes `photos/<new id>/` for one stored here.
 *
 * @param db - The database client.
 * @param photoId - A ready library photo, or a picture.
 * @param env - The environment, for the photo directory.
 * @returns The picture's id.
 * @throws ValidationFailedError `unknown_photo` for anything else: missing, deleted, hidden, not ready, or a recipe's
 *   photo, one whose files are gone that Immich doesn't have either, or one elsewhere once Immich is disconnected or
 *   the households are unlinked.
 */
export async function pictureFor(
  db: Db,
  photoId: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<string> {
  const photo = await db.photo.findFirst({
    where: {
      id: photoId,
      deletedAt: null,
      hidden: false,
      OR: [
        { source: { in: [...LIBRARY_SOURCES] }, status: "ready" },
        // Ready or not: a routine is saved with every step's picture, and one that's away now mustn't stop it.
        { source: "picture" },
      ],
    },
  });
  if (photo === null) throw unknownPhoto();
  if (photo.source === "picture") return photo.id;
  if (photo.storage === "immich" || photo.storage === "linked") {
    return namePhoto(db, photo, photo.storage);
  }
  const id = uuidv7();
  const copy = async (key: string) => {
    const parsed = parseMediaKey(key);
    if (parsed === null) throw new Error(`A photo's key isn't a media key: ${key}`);
    const bytes = await photoStore(photo.storage, env).readWhole(photoName(key));
    return bytes === null ? null : { key: mediaKey(id, parsed.rendition, parsed.format), bytes };
  };
  const [display, thumb] = await Promise.all([copy(photo.displayKey), copy(photo.thumbKey)]);
  if (display === null || thumb === null) {
    // NOTE: the row read above holds no lock, so a hiding or the sync can delete the files before they're read. Their
    // absence then means the photo just left the library, the same refusal as a hidden or deleted row, not a server
    // fault. Or the files were lost, in a restore without them, say. The library then shows the photo from Immich
    // (photos/source.ts), so it can be chosen too. Only a sync sets a checksum: without one the asset id is made up.
    if (photo.source === "immich" && photo.sourceChecksum !== null) {
      return namePhoto(db, photo, "immich");
    }
    throw unknownPhoto();
  }
  await writePhotoFiles(id, [display, thumb], env);
  try {
    await db.photo.create({
      data: {
        id,
        source: "picture",
        status: "ready",
        displayKey: display.key,
        thumbKey: thumb.key,
        width: photo.width,
        height: photo.height,
        bytes: display.bytes.length + thumb.bytes.length,
        sortedAt: fromInstant(nowInstant()),
      },
    });
  } catch (error) {
    await discardPhotoFiles(id, env);
    throw error;
  }
  return id;
}

/**
 * A picture that names a photo Immich or a linked household has, and stores nothing of it.
 *
 * Side effects: inserts the `picture` row.
 *
 * @param db - The database client.
 * @param photo - The library photo.
 * @param storage - Who has it.
 * @returns The picture's id.
 * @throws ValidationFailedError `unknown_photo` once Immich is disconnected, the households are unlinked, or the photo
 *   has left the library.
 */
async function namePhoto(db: Db, photo: Photo, storage: "immich" | "linked"): Promise<string> {
  const { sourceRef, sourceChecksum, linkId, width, height } = photo;
  const id = uuidv7();
  await db.$transaction(async (tx) => {
    // Disconnected or unlinked since the photo was read: that marked every such picture, and nothing would mark this
    // one. The lock also keeps the photo from leaving until the picture is made.
    const isThere =
      storage === "immich"
        ? (await lockConnection(tx, "share")) !== null
        : linkId !== null && (await lockLink(tx, linkId, "share"));
    if (!isThere) throw unknownPhoto();
    const where = { id: photo.id, deletedAt: null, hidden: false };
    if ((await tx.photo.count({ where })) === 0) throw unknownPhoto();
    await tx.photo.create({
      data: {
        id,
        source: "picture",
        storage,
        linkId,
        sourceRef,
        // For the picture's ETag.
        sourceChecksum,
        // The address's form, as for any photo. What's sent is typed by its own bytes.
        displayKey: mediaKey(id, "display", "webp"),
        thumbKey: mediaKey(id, "thumb", "webp"),
        width,
        height,
        sortedAt: fromInstant(nowInstant()),
      },
    });
  });
  return id;
}

/**
 * Keeps an avatar a member uploaded as a picture (PHO-1, `docs/decisions/1977-avatar-uploads.md`), for a write to set
 * next: `PUT /me/avatar` for one's own, or an admin's `PATCH /members/:id`, both through {@link pictureFor}, which takes
 * a picture as it is. Uploading sets nothing, so the member editor still saves with Save, and a picture nobody sets is
 * purged after a day like any unused one.
 *
 * Side effects: as {@link receivePhoto}, with `source: picture`.
 *
 * @param db - The database client.
 * @param principal - Who sends it: a signed-in person with a member.
 * @param body - The request's body: the image, read up to the limit.
 * @param deps - For tests, as {@link UploadDeps}.
 * @returns The picture's id and its thumbnail's address.
 * @throws ForbiddenError for a display or a login without a member; otherwise as {@link receivePhoto}.
 */
export async function uploadPicture(
  db: Db,
  principal: Principal,
  body: ReadableStream<Uint8Array> | null,
  deps: UploadDeps = {},
): Promise<UploadedPicture> {
  // A display has no files to choose from, and a PIN doesn't change that: avatars are uploaded in the app.
  if (principal.kind !== "user" || principal.memberId === null) {
    throw new ForbiddenError("Only a signed-in member uploads a picture.");
  }
  const photo = await receivePhoto(db, body, {
    ...deps,
    source: "picture",
    displaySize: PICTURE_DISPLAY_SIZE,
    limitKey: `picture:${principal.userId}`,
  });
  return { id: photo.id, url: mediaUrl(photo.thumbKey) };
}

/** For tests: the limiter, the renderer, the environment, and the time an upload is counted at. */
export interface UploadDeps {
  /** The hourly limit; the process's own by default. */
  readonly limiter?: AttemptLimiter;
  /** Makes the renditions. */
  readonly render?: typeof makeRenditions;
  /** The environment, for the photo directory and the storage limit. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** The time. */
  readonly now?: Temporal.Instant;
}

/**
 * Keeps an image someone sent as Lantern's own photo: an avatar ({@link uploadPicture}) or a recipe's cover photo
 * (`uploadRecipePhoto`). The caller has checked who sends it. The file is judged by its bytes alone and re-encoded into
 * renditions without its metadata, so its GPS position goes no further.
 *
 * Side effects: writes `photos/<id>/` and a `photo` row.
 *
 * @param db - The database client.
 * @param body - The request's body: the image, read up to the limit.
 * @param options - What the photo is, whose hourly count it goes in, and the seams of {@link UploadDeps}.
 * @param options.source - `picture` for an avatar, `recipe` for a recipe's photo.
 * @param options.displaySize - The square the display rendition fits; 1600 px when not given.
 * @param options.limitKey - The limiter's key: one count per login and kind of upload.
 * @returns The photo.
 * @throws ConflictError `too_many_uploads` past 20 an hour; StorageFullError past the household's storage limit (HOST-1),
 *   nothing kept; ValidationFailedError `file_too_large` past 15 MB, `unsupported_file` for anything but JPEG, PNG,
 *   GIF, WebP, or AVIF (HEIC included: the web role has no HEIC decoder), or `unreadable_file` for a picture that can't
 *   be decoded.
 */
export async function receivePhoto(
  db: Db,
  body: ReadableStream<Uint8Array> | null,
  options: UploadDeps & {
    readonly source: "picture" | "recipe";
    readonly displaySize?: number;
    readonly limitKey: string;
  },
): Promise<StoredPhoto> {
  if (!(options.limiter ?? pictureLimiter).allow(options.limitKey, options.now ?? nowInstant())) {
    throw new ConflictError(
      "That's a lot of pictures for one hour. Try again later.",
      "too_many_uploads",
    );
  }
  await refuseIfFull(db, options.env);
  let bytes: Uint8Array;
  try {
    // Counted as it arrives, so a body past the limit stops there rather than filling memory.
    bytes = await readCappedBytes(new Response(body), PICTURE_UPLOAD_LIMIT);
  } catch (error) {
    if (!(error instanceof BodyTooLargeError)) throw error;
    throw new ValidationFailedError("That picture is larger than 15 MB.", "file_too_large");
  }
  try {
    return await storePhoto(db, bytes, {
      source: options.source,
      uploaded: true,
      displaySize: options.displaySize,
      render: options.render,
      env: options.env,
    });
  } catch (error) {
    if (!(error instanceof PhotoStoreError)) throw error;
    if (error.code === "not_image") {
      throw new ValidationFailedError(
        "Lantern takes pictures as JPEG, PNG, WebP, AVIF, or GIF.",
        "unsupported_file",
      );
    }
    if (error.code === "unreadable") {
      throw new ValidationFailedError("Lantern couldn't read that picture.", "unreadable_file");
    }
    throw error;
  }
}

/**
 * The refusal for a photo that can't be a picture.
 *
 * @returns A ValidationFailedError `unknown_photo`.
 */
function unknownPhoto(): ValidationFailedError {
  return new ValidationFailedError("Choose a photo from the library.", "unknown_photo");
}
