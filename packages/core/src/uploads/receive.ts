// receive.ts: the public side of an upload link: what its page shows (the household's name, nothing more), and a
// relative's photo kept to wait for an adult.

// Public, so guarded: the token must open a live link, a link takes 50 photos an hour, and a photo is read up to
// 25 MB and judged by its bytes, never its name or Content-Type (docs/decisions/1127-upload-links.md).

import { nowInstant, type Temporal } from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { AttemptLimiter } from "../devices/elevation";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { uuidv7 } from "../ids";
import { sniffPhoto } from "../images/sniff";
import { BodyTooLargeError, readCappedBytes } from "../net/read-body";
import { uploadFile, writeUploadFile } from "./files";
import { liveUploadLink } from "./links";

/** The largest photo a link takes. */
export const UPLOAD_LIMIT = 25 * 1024 * 1024;

/** Photos a link takes an hour: a family's afternoon, and a cap on a leaked link. */
export const uploadLimiter = new AttemptLimiter(50, 3600);

/** The longest note kept, the caption's length. */
const MAX_NOTE = 500;

/**
 * What an upload link's page shows.
 *
 * @param db - The database client.
 * @param token - The token from the page's address.
 * @param now - The time.
 * @returns The household's name.
 * @throws NotFoundError for a token that opens no live link.
 */
export async function uploadPage(
  db: Db,
  token: string,
  now: Temporal.Instant = nowInstant(),
): Promise<{ household: string }> {
  if ((await liveUploadLink(db, token, now)) === null) {
    throw new NotFoundError("This upload link doesn't work any more.");
  }
  const household = await db.household.findFirst({ select: { name: true } });
  return { household: household?.name ?? "" };
}

/**
 * Keeps a relative's photo to wait for an adult.
 *
 * Side effects: writes the file under `uploads/`, then the `photo_upload` row, and the link's last use; publishes an
 * `upload` notice.
 *
 * @param db - The database client.
 * @param token - The token from the page's address.
 * @param upload - The request's body: the photo's bytes, read up to the limit.
 * @param note - The relative's note, or null.
 * @param deps - For tests: the limiter, the environment, and the time.
 * @param deps.limiter - The hourly limit; the process's own by default.
 * @param deps.env - The environment, for APP_DATA_DIR.
 * @param deps.now - The time.
 * @returns The upload's id.
 * @throws NotFoundError for a token that opens no live link; ConflictError `too_many_uploads` past 50 an hour;
 *   ValidationFailedError `file_too_large` past 25 MB or `unsupported_file` for anything but a photo Lantern reads.
 */
export async function receiveUpload(
  db: Db,
  token: string,
  upload: ReadableStream<Uint8Array> | null,
  note: string | null,
  deps: {
    readonly limiter?: AttemptLimiter;
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly now?: Temporal.Instant;
  } = {},
): Promise<{ id: string }> {
  const now = deps.now ?? nowInstant();
  const link = await liveUploadLink(db, token, now);
  if (link === null) throw new NotFoundError("This upload link doesn't work any more.");
  if (!(deps.limiter ?? uploadLimiter).allow(`upload:${link.id}`, now)) {
    throw new ConflictError(
      "That's a lot of photos for one hour. Try again later.",
      "too_many_uploads",
    );
  }
  let bytes: Uint8Array;
  try {
    // Counted as it arrives, so a body past the limit stops there rather than filling memory.
    bytes = await readCappedBytes(new Response(upload), UPLOAD_LIMIT);
  } catch (error) {
    if (!(error instanceof BodyTooLargeError)) throw error;
    throw new ValidationFailedError("That photo is larger than 25 MB.", "file_too_large");
  }
  const type = sniffPhoto(bytes);
  if (type === null) {
    throw new ValidationFailedError(
      "Lantern takes photos: JPEG, PNG, HEIC, WebP, AVIF, or GIF.",
      "unsupported_file",
    );
  }
  const id = uuidv7();
  const file = uploadFile(id, type);
  // The file first, then the row: a row never points at a file that isn't there.
  await writeUploadFile(file.name, bytes, deps.env);
  const trimmed = note?.trim().slice(0, MAX_NOTE) ?? "";
  await db.$transaction(async (tx) => {
    await tx.photoUpload.create({
      data: {
        id,
        linkId: link.id,
        file: file.name,
        mimeType: file.mimeType,
        bytes: bytes.length,
        note: trimmed === "" ? null : trimmed,
      },
    });
    await tx.uploadLink.update({ where: { id: link.id }, data: { lastUsedAt: fromInstant(now) } });
    await publishChange(tx, ["upload"], [id]);
  });
  return { id };
}
