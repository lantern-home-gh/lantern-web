// receive.ts: the public side of an upload link: what its page shows (the household's name, and whether photos wait for
// approval), and a relative's photo kept to wait for an adult, or approved as it arrives where its link says so.

// Public, so guarded: the token must open a live link, a link takes 50 photos an hour, and a photo is read up to
// 25 MB and judged by its bytes, never its name or Content-Type (docs/decisions/1127-upload-links.md).

import { nowInstant, type Temporal } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { AttemptLimiter } from "../devices/elevation";
import { ConflictError, NotFoundError, ValidationFailedError } from "../errors";
import { uuidv7 } from "../ids";
import { sniffPhoto } from "../images/sniff";
import { createLogger } from "../logger";
import { BodyTooLargeError, readCappedBytes } from "../net/read-body";
import { recordServerError } from "../reports/outbox";
import { assertRoom, refuseIfFull } from "../storage/limit";
import { APPROVE_UPLOAD_QUEUE, queueApproval, type SendApproval } from "./decide";
import { removeUploadFile, uploadFile, writeUploadFile } from "./files";
import { liveUploadLink } from "./links";

/** The largest photo a link takes. */
export const UPLOAD_LIMIT = 25 * 1024 * 1024;

/** Photos a link takes an hour: a family's afternoon, and a cap on a leaked link. */
export const uploadLimiter = new AttemptLimiter(50, 3600);

const logger = createLogger("uploads");

/** The longest note kept, the caption's length. */
const MAX_NOTE = 500;

/**
 * What an upload link's page shows.
 *
 * @param db - The database client.
 * @param token - The token from the page's address.
 * @param now - The time.
 * @returns The household's name, and whether the link approves its photos as they arrive.
 * @throws NotFoundError for a token that opens no live link.
 */
export async function uploadPage(
  db: Db,
  token: string,
  now: Temporal.Instant = nowInstant(),
): Promise<{ household: string; autoApprove: boolean }> {
  const link = await liveUploadLink(db, token, now);
  if (link === null) throw new NotFoundError("This upload link doesn't work any more.");
  const household = await db.household.findFirst({ select: { name: true } });
  return { household: household?.name ?? "", autoApprove: link.autoApprove };
}

/**
 * Keeps a relative's photo to wait for an adult. Through a link that approves its photos, it's approved as it arrives
 * instead, by the same job an adult's approval queues; if that can't be queued, it waits for an adult with the reason,
 * and the relative, whose photo did arrive, isn't told of a failure.
 *
 * Side effects: writes the file under `uploads/`, then the `photo_upload` row, and the link's last use; publishes an
 * `upload` notice. Approved as it arrives, also audits `upload.approve` as the system's and queues an `approve-upload`
 * job; one that can't be queued is logged and reported.
 *
 * @param db - The database client.
 * @param token - The token from the page's address.
 * @param upload - The request's body: the photo's bytes, read up to the limit.
 * @param note - The relative's note, or null.
 * @param deps - For tests: the limiter, the environment, the queue's send, and the time.
 * @param deps.limiter - The hourly limit; the process's own by default.
 * @param deps.env - The environment, for APP_DATA_DIR and the storage limit.
 * @param deps.send - Sends the approval's job; `sendJob` by default.
 * @param deps.now - The time.
 * @returns The upload's id.
 * @throws NotFoundError for a token that opens no live link; ConflictError `too_many_uploads` past 50 an hour;
 *   StorageFullError past the household's storage limit (HOST-1), nothing kept; ValidationFailedError
 *   `file_too_large` past 25 MB or `unsupported_file` for anything but a photo Lantern reads.
 */
export async function receiveUpload(
  db: Db,
  token: string,
  upload: ReadableStream<Uint8Array> | null,
  note: string | null,
  deps: {
    readonly limiter?: AttemptLimiter;
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly send?: SendApproval;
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
  await refuseIfFull(db, deps.env);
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
  const keep = async (tx: Tx): Promise<boolean> => {
    // An original counts from the moment it waits, or a leaked link could fill the server without meeting the limit.
    await assertRoom(tx, bytes.length, deps.env);
    // Read again as it's written: a photo takes a while to arrive, and an adult who switched approval off or revoked the
    // link meanwhile decides this one themselves.
    const { autoApprove, revokedAt } = await tx.uploadLink.update({
      where: { id: link.id },
      data: { lastUsedAt: fromInstant(now) },
      select: { autoApprove: true, revokedAt: true },
    });
    const approve = autoApprove && revokedAt === null;
    await tx.photoUpload.create({
      data: {
        id,
        linkId: link.id,
        file: file.name,
        mimeType: file.mimeType,
        bytes: bytes.length,
        note: trimmed === "" ? null : trimmed,
        decidedAt: approve ? fromInstant(now) : null,
      },
    });
    if (approve) {
      // The adult who turned it on is in the link's own audit rows; no one looked at this photo.
      await recordAudit(tx, {
        principal: "system",
        action: "upload.approve",
        entity: "photo_upload",
        entityId: id,
        diff: { linkId: link.id },
      });
    }
    await publishChange(tx, ["upload"], [id]);
    return approve;
  };
  let approved: boolean;
  try {
    approved = await db.$transaction(keep);
  } catch (error) {
    // Nothing else would ever remove a file no row names. But a connection lost as the row commits fails here too, with
    // the photo waiting for an adult and this its only copy, so the file stays unless the row is known to be missing.
    const row = await db.photoUpload
      .findUnique({ where: { id }, select: { id: true } })
      .catch(() => undefined);
    if (row === null) await removeUploadFile(file.name, deps.env).catch(() => undefined);
    throw error;
  }
  if (approved) {
    try {
      await queueApproval(db, id, "internal", deps.send);
    } catch (error) {
      logger.error({ err: error, uploadId: id }, "Couldn't queue an upload link's approval");
      await recordServerError(() => db, error, APPROVE_UPLOAD_QUEUE);
    }
  }
  return { id };
}
