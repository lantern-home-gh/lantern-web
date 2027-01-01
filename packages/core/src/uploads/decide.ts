// decide.ts: adults deciding relatives' uploads: the queue waiting for them, a waiting photo's file to look at,
// declining one, and approving one, which the worker carries out.

// An approval is queued (`approve-upload`) because a phone's HEIC decodes only in the worker's thread. While it runs,
// the upload stays waiting with its decision noted; a failure clears the decision and keeps the reason, so it's back in
// the queue (docs/decisions/1128-approving-uploads.md).

import { mediaKey, nowInstant, type Temporal, type WaitingUpload } from "@app/shared";
import { recordAudit } from "../audit";
import { publishChange } from "../changes/notify";
import type { Db } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { NotFoundError, UnavailableError } from "../errors";
import { removePhotoFiles, writePhotoFiles } from "../files/photos";
import { storedImmichClient, type ImmichDependencies } from "../immich/connection";
import { getHouseholdIntl } from "../household/household";
import { uuidv7 } from "../ids";
import { renderPhoto } from "../images/photo";
import { UnreadableImageError } from "../images/process";
import { sendJob } from "../jobs/queue";
import { createLogger } from "../logger";
import { authorize } from "../permissions";
import { displayRenditionSize } from "../photos/display-size";
import type { Principal } from "../principal";
import { recordServerError } from "../reports/outbox";
import { readUploadFile, removeUploadFile } from "./files";

/** The queue of approvals the worker carries out. */
export const APPROVE_UPLOAD_QUEUE = "approve-upload";

const logger = createLogger("uploads");

/** What an approval job carries. */
export interface ApproveUploadJob {
  readonly uploadId: string;
}

/**
 * The name of Lantern's album of approved uploads. NOTE: stored as data, like an Immich album's name, in the
 * household's language, which is English for now.
 */
const UPLOADS_ALBUM = "From family";

/**
 * The uploads waiting for an adult, the newest first, each with the link it came through.
 *
 * @param db - The database client.
 * @param principal - Adults and admins (`approvals.decide`).
 * @returns The uploads.
 * @throws ForbiddenError for anyone else.
 */
export async function listUploads(db: Db, principal: Principal): Promise<WaitingUpload[]> {
  authorize(principal, "approvals.decide");
  const rows = await db.photoUpload.findMany({
    where: { status: "waiting" },
    include: { link: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((row) => ({
    id: row.id,
    linkName: row.link.name,
    note: row.note,
    mimeType: row.mimeType,
    bytes: row.bytes,
    createdAt: toInstant(row.createdAt),
    approving: row.decidedAt !== null,
    errorCode: row.errorCode,
  }));
}

/**
 * A waiting upload's file, for adults to look at before deciding.
 *
 * @param db - The database client.
 * @param principal - Adults and admins (`approvals.decide`).
 * @param id - The upload.
 * @returns Its bytes and media type.
 * @throws ForbiddenError for anyone else; NotFoundError for an upload not waiting, or whose file is gone.
 */
export async function openUploadFile(
  db: Db,
  principal: Principal,
  id: string,
): Promise<{ bytes: Uint8Array; mimeType: string }> {
  authorize(principal, "approvals.decide");
  const upload = await db.photoUpload.findFirst({ where: { id, status: "waiting" } });
  const bytes = upload === null ? null : await readUploadFile(upload.file);
  if (upload === null || bytes === null) throw new NotFoundError("There is no such upload.");
  return { bytes, mimeType: upload.mimeType };
}

/**
 * Declines a waiting upload: it never shows, and its file is deleted.
 *
 * Side effects: sets the upload `declined`; audits `upload.decline`; publishes an `upload` notice; deletes the file.
 *
 * @param db - The database client.
 * @param principal - Adults and admins (`approvals.decide`).
 * @param id - The upload.
 * @param now - The time.
 * @throws ForbiddenError for anyone else; NotFoundError for an upload not waiting, or being approved.
 */
export async function declineUpload(
  db: Db,
  principal: Principal,
  id: string,
  now: Temporal.Instant = nowInstant(),
): Promise<void> {
  authorize(principal, "approvals.decide");
  const file = await db.$transaction(async (tx) => {
    const upload = await tx.photoUpload.findFirst({
      where: { id, status: "waiting", decidedAt: null },
    });
    if (upload === null) throw new NotFoundError("There is no such upload waiting.");
    await tx.photoUpload.update({
      where: { id },
      data: {
        status: "declined",
        decidedById: principal.kind === "user" ? principal.memberId : null,
        decidedAt: fromInstant(now),
      },
    });
    await recordAudit(tx, {
      principal,
      action: "upload.decline",
      entity: "photo_upload",
      entityId: id,
      diff: {},
    });
    await publishChange(tx, ["upload"], [id]);
    return upload.file;
  });
  await removeUploadFile(file);
}

/** Sends an approval's job to the worker; `sendJob` outside tests. */
export type SendApproval = (queue: string, data: ApproveUploadJob) => Promise<unknown>;

/**
 * Takes an approval back, so the upload waits for an adult again. Only one still waiting: a failure can arrive after the
 * approval was saved (a commit whose answer was lost), and an approved upload must keep who decided it and no reason.
 *
 * Side effects: clears who decided and when, and sets the reason; publishes an `upload` notice. Nothing for an upload
 * no longer waiting.
 *
 * @param db - The database client.
 * @param uploadId - The upload.
 * @param errorCode - Why, for the adult to see, or null when they're told another way.
 */
async function takeBack(db: Db, uploadId: string, errorCode: string | null): Promise<void> {
  await db.$transaction(async (tx) => {
    const { count } = await tx.photoUpload.updateMany({
      where: { id: uploadId, status: "waiting" },
      data: { errorCode, decidedAt: null, decidedById: null },
    });
    if (count > 0) await publishChange(tx, ["upload"], [uploadId]);
  });
}

/**
 * Removes an approved upload's original, once its photo is saved elsewhere. The approval stands whatever happens here:
 * a file left behind takes only space, so a failure is logged and reported rather than thrown.
 *
 * Side effects: deletes the file; on a failure, logs it and keeps a server error report while the household sends them.
 *
 * @param db - The database client.
 * @param upload - The approved upload.
 * @param upload.id - Its id.
 * @param upload.file - Its file's name.
 * @param env - The environment, for APP_DATA_DIR.
 */
async function removeOriginal(
  db: Db,
  upload: { readonly id: string; readonly file: string },
  env: Readonly<Record<string, string | undefined>> | undefined,
): Promise<void> {
  try {
    await removeUploadFile(upload.file, env);
  } catch (error) {
    logger.error({ err: error, uploadId: upload.id }, "Couldn't remove an approved upload's file");
    await recordServerError(() => db, error, APPROVE_UPLOAD_QUEUE);
  }
}

/**
 * Queues the worker to carry out an approval already noted on the upload. If no job can be sent, nothing would ever
 * carry the decision out, so it's taken back: kept, it left the upload approving for good, since approving again returns
 * early and declining needs no decision (#1370).
 *
 * Side effects: an `approve-upload` job; or, when it can't be sent, as {@link takeBack}.
 *
 * @param db - The database client.
 * @param uploadId - The upload, its decision committed.
 * @param errorCode - The reason to leave on the upload if its job can't be sent, or null for none.
 * @param send - Sends the job.
 * @throws The queue's error, once the decision is taken back.
 */
export async function queueApproval(
  db: Db,
  uploadId: string,
  errorCode: string | null,
  send: SendApproval = sendJob,
): Promise<void> {
  try {
    await send(APPROVE_UPLOAD_QUEUE, { uploadId });
  } catch (error) {
    await takeBack(db, uploadId, errorCode);
    throw error;
  }
}

/**
 * Approves a waiting upload: notes the decision and queues the worker to carry it out, repeatably while it waits.
 *
 * Side effects: sets who decided and when; audits `upload.approve`; publishes an `upload` notice; queues an
 * `approve-upload` job. A job that can't be queued takes the decision back (with another notice) before the error goes on.
 *
 * @param db - The database client.
 * @param principal - Adults and admins (`approvals.decide`).
 * @param id - The upload.
 * @param deps - For tests: the queue's send, and the time.
 * @param deps.send - Sends the job; `sendJob` by default.
 * @param deps.now - The time.
 * @throws ForbiddenError for anyone else; NotFoundError for an upload not waiting; the queue's error when the job
 *   can't be sent.
 */
export async function approveUpload(
  db: Db,
  principal: Principal,
  id: string,
  deps: {
    readonly send?: SendApproval;
    readonly now?: Temporal.Instant;
  } = {},
): Promise<void> {
  authorize(principal, "approvals.decide");
  const queued = await db.$transaction(async (tx) => {
    const upload = await tx.photoUpload.findFirst({ where: { id, status: "waiting" } });
    if (upload === null) throw new NotFoundError("There is no such upload waiting.");
    if (upload.decidedAt !== null) return false;
    await tx.photoUpload.update({
      where: { id },
      data: {
        decidedById: principal.kind === "user" ? principal.memberId : null,
        decidedAt: fromInstant(deps.now ?? nowInstant()),
        errorCode: null,
      },
    });
    await recordAudit(tx, {
      principal,
      action: "upload.approve",
      entity: "photo_upload",
      entityId: id,
      diff: {},
    });
    await publishChange(tx, ["upload"], [id]);
    return true;
  });
  // No reason is left on it: the adult is there to see the request fail.
  if (queued) await queueApproval(db, id, null, deps.send);
}

/**
 * Carries out an approval (the worker's `approve-upload` job). While Immich is connected the photo goes there: uploaded
 * as sent, added to the album an admin chose for uploads, described with the relative's note, and brought back by the
 * sync, which runs next. Otherwise it's rendered as any library photo is and kept in Lantern's From family album, made
 * the first time, with the note as its caption.
 *
 * The original is deleted only once Immich has answered that it holds the photo outside its trash. Until then it may be
 * the only copy, so an answer that's missing, unclear, or "in the trash" puts the upload back in the queue instead.
 *
 * Network calls: with Immich, four calls to it (upload, read back, add to the album, describe).
 *
 * Side effects: writes the photo's files and row, the album and its link, and sets the upload `approved` with its
 * photo; publishes `photo`, `album`, and `upload` notices; deletes the uploaded file. A failure clears the decision and
 * keeps its reason instead, so the upload is back in the queue: an unexpected one as `internal`, before it goes on.
 *
 * @param db - The database client.
 * @param uploadId - The upload.
 * @param deps - The HEIC thread, and for tests the environment and the time.
 * @param deps.heicThread - The HEIC decoding thread's script.
 * @param deps.immich - Immich's fetch and secret; the environment's by default.
 * @param deps.env - The environment, for APP_DATA_DIR.
 * @param deps.now - The time.
 * @returns What became of it: `approved`, a failure's code, or `skipped` when it's no longer waiting to be approved.
 * @throws Whatever failed unexpectedly (a full disk, the database), once the upload is back in the queue.
 */
export async function runUploadApproval(
  db: Db,
  uploadId: string,
  deps: {
    readonly heicThread: URL;
    readonly immich?: ImmichDependencies;
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly now?: Temporal.Instant;
  },
): Promise<string> {
  const now = deps.now ?? nowInstant();
  const upload = await db.photoUpload.findUnique({ where: { id: uploadId } });
  if (upload?.status !== "waiting" || upload.decidedAt === null) return "skipped";
  const fail = async (code: string): Promise<string> => {
    await takeBack(db, uploadId, code);
    return code;
  };
  // Any other failure (a full disk, the database, a decrypt) puts it back in the queue too, then goes on to the worker's
  // log: left approving, nothing would ever carry it out or let it be declined (#1370).
  try {
    const bytes = await readUploadFile(upload.file, deps.env);
    if (bytes === null) return await fail("file_missing");
    const server = await db.immichServer.findUnique({
      where: { singleton: true },
      select: { uploadsAlbum: { select: { immichAlbumId: true, deletedAt: true } } },
    });
    if (server !== null) {
      // Into Immich, the household's library, which the sync then brings it back from as any photo.
      const album = server.uploadsAlbum;
      if (album?.immichAlbumId == null || album.deletedAt !== null) {
        return await fail("no_uploads_album");
      }
      const client = await storedImmichClient(db, deps.immich);
      if (client === null) return await fail("immich_unreachable");
      let assetId: string;
      try {
        assetId = await client.uploadAsset({
          bytes,
          filename: upload.file,
          mimeType: upload.mimeType,
          createdAt: toInstant(upload.createdAt),
          deviceAssetId: upload.id,
        });
        // Immich answers a file it already has with that asset, even one in its trash, which it deletes for good later
        // and no listing shows meanwhile. Asked for every upload rather than only a duplicate: the file here goes on
        // this answer alone.
        if (await client.isTrashed(assetId)) return await fail("immich_trashed");
        await client.addToAlbum(album.immichAlbumId, [assetId]);
        if (upload.note !== null) await client.setDescription(assetId, upload.note);
      } catch (error) {
        if (error instanceof UnavailableError) {
          return await fail(error.code ?? "immich_unreachable");
        }
        throw error;
      }
      await db.$transaction(async (tx) => {
        await tx.photoUpload.update({
          where: { id: uploadId },
          data: { status: "approved", immichAssetId: assetId, errorCode: null },
        });
        // The sync brings it in at the worker's next minute rather than its 15-minute round.
        await tx.immichServer.update({
          where: { singleton: true },
          data: { nextSyncAt: fromInstant(now) },
        });
        await publishChange(tx, ["upload", "immich"], [uploadId]);
      });
      await removeOriginal(db, upload, deps.env);
      return "approved";
    }
    let rendered: Awaited<ReturnType<typeof renderPhoto>>;
    try {
      rendered = await renderPhoto(bytes, {
        heicThread: deps.heicThread,
        timeZone: (await getHouseholdIntl(db)).timeZone,
        displaySize: await displayRenditionSize(db),
      });
    } catch (error) {
      if (error instanceof UnreadableImageError) return await fail(error.reason);
      throw error;
    }
    const id = uuidv7();
    const displayKey = mediaKey(id, "display", "webp");
    const thumbKey = mediaKey(id, "thumb", "webp");
    // The files first, then the row; if the row can't be saved, the files go.
    await writePhotoFiles(
      id,
      [
        { key: displayKey, bytes: rendered.display.bytes },
        { key: thumbKey, bytes: rendered.thumb.bytes },
      ],
      deps.env,
    );
    try {
      await db.$transaction(async (tx) => {
        const album =
          (await tx.album.findUnique({ where: { isUploads: true } })) ??
          (await tx.album.create({ data: { name: UPLOADS_ALBUM, isUploads: true } }));
        if (album.deletedAt !== null) {
          await tx.album.update({ where: { id: album.id }, data: { deletedAt: null } });
        }
        const takenAt = rendered.takenAt === null ? null : fromInstant(rendered.takenAt);
        await tx.photo.create({
          data: {
            id,
            source: "upload",
            sourceRef: uploadId,
            // No check against the storage limit: the original was let in under it and stops counting in this same
            // commit, and refusing would leave a full household only declining its relatives' photos.
            uploaded: true,
            displayKey,
            thumbKey,
            status: "ready",
            width: rendered.display.width,
            height: rendered.display.height,
            displaySize: await displayRenditionSize(tx),
            bytes: rendered.display.bytes.length + rendered.thumb.bytes.length,
            caption: upload.note,
            takenAt,
            sortedAt: takenAt ?? fromInstant(now),
            albums: { create: { albumId: album.id } },
          },
        });
        await tx.photoUpload.update({
          where: { id: uploadId },
          data: { status: "approved", photoId: id, errorCode: null },
        });
        await publishChange(tx, ["photo", "album", "upload"], [id, album.id, uploadId]);
      });
    } catch (error) {
      await removePhotoFiles(id, deps.env);
      throw error;
    }
    await removeOriginal(db, upload, deps.env);
    return "approved";
  } catch (error) {
    await fail("internal").catch(() => undefined);
    throw error;
  }
}
