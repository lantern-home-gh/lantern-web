// move-to-bucket.ts: the worker's move of uploaded photos, and of relatives' waiting originals, from this server's disk
// into the storage bucket, one file at a time, so that no step can leave a photo without a copy.

// Each photo takes two turns. In the first its files are put in the bucket and checked there, and its row then says
// `bucket`. In the second, a minute or more later, they're checked once more and the disk's go. A run may stop after
// any step, and the next one goes on from what the row says. Nothing here relies on being the only run: every change to
// a row asks that it still be as it was read (docs/decisions/2173-moving-uploads.md).

import { createHash } from "node:crypto";
import { nowInstant, type Temporal } from "@app/shared";
import type { Db } from "../db";
import { fromInstant } from "../db/dates";
import { DomainError, NotFoundError } from "../errors";
import type { PhotoStorage } from "../generated/prisma/client";
import { S3Error } from "../integrations/s3/failure";
import { createLogger, type Logger } from "../logger";
import { recordServerError } from "../reports/outbox";
import { claimBucket } from "./bucket-marker";
import { getBucket, PhotosUnreachableError, type Bucket } from "./bucket-store";
import { diskStore } from "./disk-store";
import { photoStore } from "./photos";
import {
  photoFolder,
  photoName,
  uploadName,
  type FileStore,
  type StoredFolder,
  type StoredName,
} from "./store";

/** The job this is, for a report of a move that failed. */
const JOB = "move-uploads";

/** How long a run begins new photos for. The last one may then take {@link CLAIM}'s rest, over a slow line. */
const RUN = { minutes: 3 } as const;
/** How long no other run begins: past any run's end, so it only matters after one that died. */
const CLAIM = { minutes: 15 } as const;
/**
 * How long files stay on the disk once their row says `bucket`. A request that read the row, or the file's size, just
 * before then still finds the file there.
 */
const GRACE = { minutes: 1 } as const;
/** When a photo that failed is tried again, the others going first meanwhile; one whose file is lost hardly needs it. */
const RETRY = { hours: 1 } as const;
const RETRY_LOST = { hours: 24 } as const;
/** Photos the bucket may answer wrongly about, one after another, before it's taken to be what's wrong. */
const WRONG_IN_A_ROW = 5;
/** The longest wait between runs while the bucket is what's wrong; the first is a minute, and each doubles. */
const BACKOFF_MAX_MINUTES = 15;
/** How much is read back at once where the service gives no checksum, so a file is never in memory twice. */
const PART = 4 * 1024 * 1024;

/** A photo that moves, as its row must still be when it's changed. */
const UPLOADED = { uploaded: true, status: "ready", hidden: false, deletedAt: null } as const;
/** A relative's original that moves. One being approved is left alone: its file goes as soon as that's done. */
const WAITING = { status: "waiting", decidedAt: null } as const;

/** What a run did. */
export type MoveOutcome = "off" | "idle" | "waiting" | "done" | "stopped";

export interface MoveOptions {
  /** The environment, for APP_DATA_DIR and APP_S3_*. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** The time, asked for at every step. */
  readonly clock?: () => Temporal.Instant;
  readonly logger?: Logger;
}

/** What a row is changed to. */
interface Change {
  readonly storage?: "bucket";
  readonly moveAfter: Date | null;
}

/** A photo or an original whose turn it is. */
interface Item {
  /** Whether its row already says `bucket`, so that only the disk's copies are left to go. */
  readonly moved: boolean;
  /** What its files take together, by its row; null where that was never recorded. */
  readonly bytes: number | null;
  /** Its files. Throws for a row that names none Lantern could have made, which is then that photo's failure alone. */
  readonly names: () => readonly StoredName[];
  /** All of them together. */
  readonly target: () => StoredName | StoredFolder;
  /** Changes the row, if it still says what it did when it was read. False when it doesn't. */
  readonly change: (data: Change) => Promise<boolean>;
  /** Whether the household still has it, wherever its row says it is. */
  readonly isKept: () => Promise<boolean>;
}

/**
 * Which rows have a turn: new ones, ones whose wait is over, and ones whose files on the disk are still to go.
 *
 * @param at - Now.
 * @returns The condition.
 */
function dueAt(at: Temporal.Instant) {
  const either: PhotoStorage[] = ["local", "bucket"];
  return {
    OR: [
      { storage: "local" as const, moveAfter: null },
      { storage: { in: either }, moveAfter: { lte: fromInstant(at) } },
    ],
  };
}

/** New ones first, so that ones that keep failing hold up nobody. */
const NEXT = [{ moveAfter: { sort: "asc", nulls: "first" } }, { id: "asc" }] as const;

/**
 * The next one due: an original first, since those are large.
 *
 * @param db - The database client.
 * @param at - Now.
 * @returns It, or null when none is.
 */
async function nextItem(db: Db, at: Temporal.Instant): Promise<Item | null> {
  const upload = await db.photoUpload.findFirst({
    where: { ...WAITING, ...dueAt(at) },
    orderBy: [...NEXT],
    select: { id: true, file: true, storage: true, bytes: true },
  });
  if (upload !== null) {
    return {
      moved: upload.storage === "bucket",
      bytes: upload.bytes,
      names: () => [uploadName(upload.file)],
      target: () => uploadName(upload.file),
      change: async (data) =>
        (await db.photoUpload.updateMany({ where: { ...upload, ...WAITING }, data })).count > 0,
      isKept: async () =>
        (await db.photoUpload.count({ where: { id: upload.id, status: "waiting" } })) > 0,
    };
  }
  const photo = await db.photo.findFirst({
    where: { ...UPLOADED, ...dueAt(at) },
    orderBy: [...NEXT],
    select: { id: true, displayKey: true, thumbKey: true, storage: true, bytes: true },
  });
  if (photo === null) return null;
  return {
    moved: photo.storage === "bucket",
    bytes: photo.bytes,
    names: () => [photoName(photo.displayKey), photoName(photo.thumbKey)],
    target: () => photoFolder(photo.id),
    change: async (data) =>
      (await db.photo.updateMany({ where: { ...photo, ...UPLOADED }, data })).count > 0,
    isKept: async () =>
      (await db.photo.count({ where: { id: photo.id, hidden: false, deletedAt: null } })) > 0,
  };
}

/**
 * Whether the bucket holds exactly these bytes under a key.
 *
 * @param bucket - The bucket.
 * @param key - The key.
 * @param bytes - The file.
 * @returns True only on the service's word about every byte: its MD5, or the bytes themselves where it gives none. False
 *   for other bytes, and null when nothing is there.
 */
async function holds(
  bucket: Bucket,
  key: string,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<boolean | null> {
  const { client } = bucket;
  const head = await client.head(key);
  if (head === null) return null;
  if (head.size !== bytes.byteLength) return false;
  if (head.md5 !== null) return head.md5 === createHash("md5").update(bytes).digest("hex");
  for (let start = 0; start < bytes.byteLength; start += PART) {
    const end = Math.min(start + PART, bytes.byteLength) - 1;
    const part = await client.get(key, { range: { start, end } });
    if (part?.status !== 206) return false;
    if (Buffer.compare(part.bytes, bytes.subarray(start, end + 1)) !== 0) return false;
  }
  return true;
}

/**
 * Makes sure a file is in the bucket, whole. It's asked first, since a run that stopped may have put it there.
 *
 * Other bytes there mean that one of the two is damaged, since a name's bytes never change. The disk's has the size its
 * row gives ({@link takeTurn}), so one of another size in the bucket goes to `deleted/` and is replaced. With two of the
 * same size nothing says which is the photo, so both stay as they are.
 *
 * @param bucket - The bucket.
 * @param name - The file.
 * @param env - The environment, for the disk.
 * @throws NotFoundError `file_missing` when neither place has it, or they can't be told apart; S3Error when the bucket
 *   didn't keep what it was sent, or can't be asked; the disk's own error for a file that can't be read.
 */
async function copyToBucket(
  bucket: Bucket,
  name: StoredName,
  env: NonNullable<MoveOptions["env"]>,
): Promise<void> {
  const key = bucket.prefix + name;
  const bytes = await diskStore(env).readWhole(name);
  if (bytes === null) {
    // Moved before an older database was restored, which says it's here. Nothing is left to compare it with.
    if ((await bucket.client.head(key)) !== null) return;
    throw new NotFoundError("The photo's file is missing.", "file_missing");
  }
  const held = await holds(bucket, key, bytes);
  if (held === true) return;
  if (held === false) {
    if ((await bucket.client.head(key))?.size === bytes.byteLength) {
      throw new NotFoundError("One of a photo's two copies is damaged.", "file_missing");
    }
    await bucket.store.remove(name);
  }
  await bucket.store.write(name, bytes);
  if ((await holds(bucket, key, bytes)) !== true) {
    throw new S3Error("s3_bad_response", "another object");
  }
}

/**
 * Whether a photo's files, as a store has them, take what its row says they do.
 *
 * @param store - The store.
 * @param item - The photo.
 * @returns False when one is missing or cut short. True where the row doesn't say.
 * @throws The store's error for a file it can't get at.
 */
async function isWhole(store: FileStore, item: Item): Promise<boolean> {
  if (item.bytes === null) return true;
  let size = 0;
  for (const name of item.names()) size += (await store.stat(name))?.size ?? 0;
  return size === item.bytes;
}

/**
 * Gives a photo its turn.
 *
 * Files that are too short on the disk go nowhere: a copy put back from a backup that broke off, or is still being made.
 * Moved, they'd take the place of the whole ones, in the bucket or about to be written. If the bucket has those, as after
 * an older database was restored, they're the photo, and only the disk's copies are left to go.
 *
 * @param item - The photo.
 * @param bucket - The bucket, known to be this household's.
 * @param env - The environment.
 * @param clock - The time.
 * @throws NotFoundError `file_missing` when neither place has the photo whole; as {@link copyToBucket}.
 */
async function takeTurn(
  item: Item,
  bucket: Bucket,
  env: NonNullable<MoveOptions["env"]>,
  clock: () => Temporal.Instant,
): Promise<void> {
  if (await isWhole(photoStore("local", env), item)) {
    for (const name of item.names()) await copyToBucket(bucket, name, env);
  } else if (!(await isWhole(bucket.store, item))) {
    throw new NotFoundError("A photo's file is missing or damaged.", "file_missing");
  }
  if (item.moved) await diskStore(env).discard(item.target());
  const change: Change = item.moved
    ? { moveAfter: null }
    : { storage: "bucket", moveAfter: fromInstant(clock().add(GRACE)) };
  // In the second turn too: a photo hidden during it may have been put back in the bucket just after it was removed.
  if (!(await item.change(change))) await putAside(item, bucket);
}

/**
 * Deals with what was put in the bucket for a row that has changed since. Hidden, deleted, or decided meanwhile, it goes
 * where removing it would have put it, had it been there by then. Otherwise it's left: it may be the copy another run has
 * just moved the row to, or it's the one the next run will find.
 *
 * @param item - The photo.
 * @param bucket - The bucket.
 */
async function putAside(item: Item, bucket: Bucket): Promise<void> {
  if (!(await item.isKept())) await bucket.store.remove(item.target());
}

/**
 * What stopped a photo or a run, without the words the store puts around it for the family.
 *
 * @param error - What was thrown.
 * @returns The bucket's own error, or the error as it is.
 */
function causeOf(error: unknown): unknown {
  return error instanceof PhotosUnreachableError ? (error.cause ?? error) : error;
}

/**
 * The code Settings has words for.
 *
 * @param error - What failed.
 * @returns Its code; `move_failed` for anything without one, such as a disk that can't be read.
 */
function codeOf(error: unknown): string {
  return (error instanceof DomainError ? error.code : undefined) ?? "move_failed";
}

/**
 * Whether a failure is the bucket's for every photo, such as an outage or a refused key.
 *
 * @param error - What failed.
 * @returns True when no other photo would fare better now.
 */
function isOutage(error: unknown): boolean {
  return error instanceof S3Error && error.code !== "s3_bad_response";
}

/**
 * Makes a photo whose turn failed wait. Even in an outage: one too large for a slow line looks just like one, and would
 * otherwise come first in every run and end it.
 *
 * @param item - The photo.
 * @param bucket - The bucket.
 * @param cause - Why its turn failed.
 * @param at - Now.
 * @returns False for one hidden or decided while it was read, whose files went with that: no failure, then.
 */
async function postpone(
  item: Item,
  bucket: Bucket,
  cause: unknown,
  at: Temporal.Instant,
): Promise<boolean> {
  const wait = codeOf(cause) === "file_missing" ? RETRY_LOST : RETRY;
  if (await item.change({ moveAfter: fromInstant(at.add(wait)) })) return true;
  if (!isOutage(cause)) await putAside(item, bucket);
  return false;
}

/**
 * Moves what it can in one run.
 *
 * @param db - The database client.
 * @param bucket - The bucket.
 * @param householdId - This household's id.
 * @param options - The environment and the time.
 * @returns How many photos had a turn that went well, the last failure that leaves one waiting, and what stopped the run,
 *   if anything did.
 * @throws The database's own error.
 */
async function moveAll(
  db: Db,
  bucket: Bucket,
  householdId: string,
  options: Required<Pick<MoveOptions, "env" | "clock">>,
): Promise<{ done: number; failure: unknown; stopped: unknown }> {
  const { env, clock } = options;
  const until = clock().add(RUN).epochMilliseconds;
  let done = 0;
  let failure: unknown = null;
  let wrong = 0;
  try {
    await claimBucket(db, bucket, householdId);
    while (wrong < WRONG_IN_A_ROW && clock().epochMilliseconds < until) {
      const item = await nextItem(db, clock());
      if (item === null) break;
      try {
        await takeTurn(item, bucket, env, clock);
        done += 1;
        wrong = 0;
      } catch (error) {
        const cause = causeOf(error);
        if (await postpone(item, bucket, cause, clock())) failure = cause;
        if (isOutage(cause)) throw cause;
        if (cause instanceof S3Error) wrong += 1;
      }
    }
  } catch (error) {
    const cause = causeOf(error);
    // The bucket's own errors and its mark's. Anything else, such as the database, is the job's failure.
    if (!(cause instanceof DomainError)) throw error;
    return { done, failure, stopped: cause };
  }
  return { done, failure, stopped: wrong < WRONG_IN_A_ROW ? null : failure };
}

/**
 * Moves uploaded photos and waiting originals into the storage bucket (the worker's `move-uploads` job), for a few
 * minutes at most. Nothing else moves: what Lantern fetched or made itself, and receipts, stay where the server's own
 * backups hold them.
 *
 * Network calls: to the bucket, and none when nothing is due.
 *
 * Side effects: writes to the bucket, its mark included; changes `storage` and `move_after` on `photo` and
 * `photo_upload`, and the `bucket_move` row; deletes the disk's copies of what the bucket was checked to hold. A new
 * failure is logged and reported once, however often it's met again.
 *
 * @param db - The database client.
 * @param options - The environment, the time, and the logger.
 * @returns `off` without a bucket or a household, `idle` with nothing due, `waiting` during a backoff or another run,
 *   else `done`, or `stopped` when the bucket or its mark ended the run.
 * @throws Error for APP_S3_* that can't be right, and for a database that can't be reached.
 */
export async function moveUploads(db: Db, options: MoveOptions = {}): Promise<MoveOutcome> {
  const { env = process.env, clock = nowInstant, logger = createLogger("files") } = options;
  const bucket = getBucket(env);
  const household = bucket && (await db.household.findFirst({ select: { id: true } }));
  if (bucket === null || household === null) return "off";
  if ((await nextItem(db, clock())) === null) return "idle";
  const row = { where: { singleton: true } };
  // Not an upsert, which fails where two workers make the row at once.
  await db.bucketMove.createMany({ data: {}, skipDuplicates: true });
  const before = await db.bucketMove.findFirstOrThrow(row);
  // In one statement, so two workers, as during an upgrade, can't both start.
  const claimed = await db.bucketMove.updateMany({
    where: {
      singleton: true,
      OR: [{ nextRunAt: null }, { nextRunAt: { lte: fromInstant(clock()) } }],
    },
    data: { nextRunAt: fromInstant(clock().add(CLAIM)) },
  });
  if (claimed.count === 0) return "waiting";

  const { done, failure, stopped } = await moveAll(db, bucket, household.id, { env, clock });
  const error = stopped ?? failure;
  // A run that got somewhere starts the backoff afresh.
  const failures = stopped === null ? 0 : done > 0 ? 1 : before.failures + 1;
  const minutes = Math.min(BACKOFF_MAX_MINUTES, 2 ** (failures - 1));
  // A photo that failed earlier still waits out its hour, so what's wrong with it stands. What stopped the last run
  // doesn't, now that one went well: an admin who has put the key right mustn't be told it's still refused.
  const isWaiting = error === null && (await countFailed(db)) > 0;
  const left = before.failures > 0 ? "move_failed" : before.errorCode;
  const errorCode = error === null ? (isWaiting ? left : null) : codeOf(error);
  await db.bucketMove.updateMany({
    ...row,
    data: {
      failures,
      errorCode,
      nextRunAt: stopped === null ? null : fromInstant(clock().add({ minutes })),
    },
  });
  if (error !== null && errorCode !== before.errorCode) {
    logger.error({ err: error }, "Couldn't move uploaded photos to the storage bucket");
    await recordServerError(() => db, error, JOB);
  }
  return stopped === null ? "done" : "stopped";
}

/**
 * How many photos on the disk failed when they were last tried.
 *
 * @param db - The database client.
 * @returns The count.
 */
async function countFailed(db: Db): Promise<number> {
  const failed = { storage: "local", moveAfter: { not: null } } as const;
  return (
    (await db.photo.count({ where: { ...UPLOADED, ...failed } })) +
    (await db.photoUpload.count({ where: { ...WAITING, ...failed } }))
  );
}

/** How the move stands. */
export interface MoveStatus {
  /** Photos and originals still only on the disk. */
  readonly waiting: number;
  /** Why some of them are, by code; null when none waits, or nothing is wrong. */
  readonly error: string | null;
}

/**
 * How the move to the bucket stands, for Settings → Storage.
 *
 * @param db - The database client.
 * @returns The status.
 */
export async function moveStatus(db: Db): Promise<MoveStatus> {
  const [photos, uploads, state] = await Promise.all([
    db.photo.count({ where: { ...UPLOADED, storage: "local" } }),
    db.photoUpload.count({ where: { status: "waiting", storage: "local" } }),
    db.bucketMove.findFirst({ where: { singleton: true }, select: { errorCode: true } }),
  ]);
  const waiting = photos + uploads;
  return { waiting, error: waiting === 0 ? null : (state?.errorCode ?? null) };
}
