// limit.ts: the most the photos people upload may take: what the limit is, how much of it is used, and the checks an
// upload passes before it's kept.

// Counted from the rows, so what's used is one query and stays right wherever the files are kept. Only the web server
// adds what counts (avatars, recipes' photos, relatives' photos): an approval swaps an original already counted for its
// renditions, so it's never refused. See docs/decisions/2102-storage-limit.md.

import type { Tx } from "../db";
import { StorageFullError } from "../errors";

type Env = Readonly<Record<string, string | undefined>>;

/** What a hosted household's uploads may take when APP_STORAGE_LIMIT_MB doesn't say: 1 GB. */
const HOSTED_LIMIT_MB = 1000;
/** A megabyte as Settings → Storage counts one, so 1,000 of them read as 1 GB. */
const MEGABYTE = 1_000_000;
/** The advisory lock the uploads that count take in turn. */
const STORAGE_LOCK = 2102;

/**
 * The limit on the photos people upload.
 *
 * @param env - The environment, for APP_STORAGE_LIMIT_MB and APP_PLAN; the process's own by default.
 * @returns The bytes they may take: APP_STORAGE_LIMIT_MB's when set, else 1 GB on a hosted household (any APP_PLAN, a
 *   mistyped one too, so a mistake never lifts the limit), else null for none.
 * @throws Error when APP_STORAGE_LIMIT_MB isn't a whole number of 1 or more.
 */
export function storageLimit(env: Env = process.env): number | null {
  const value = (env.APP_STORAGE_LIMIT_MB ?? "").trim();
  if (value === "") return (env.APP_PLAN ?? "") === "" ? null : HOSTED_LIMIT_MB * MEGABYTE;
  const megabytes = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(megabytes * MEGABYTE) || megabytes < 1) {
    throw new Error(
      `APP_STORAGE_LIMIT_MB must be a whole number of megabytes, 1 or more; got "${value}".`,
    );
  }
  return megabytes * MEGABYTE;
}

/**
 * How much the photos people uploaded take: the ones Lantern keeps, and the relatives' originals waiting for an adult.
 * The files of a hidden photo, a declined upload, and one that went to Immich are gone, so none of those count.
 *
 * NOTE: one statement, so an approval that commits meanwhile, which takes an original away and adds its renditions, is
 * counted before or after, never as both or neither.
 *
 * @param tx - The transaction, or the client outside one.
 * @returns The bytes.
 */
export async function uploadedBytes(tx: Tx): Promise<number> {
  const rows = await tx.$queryRaw<{ bytes: number }[]>`
    SELECT (
      (SELECT COALESCE(SUM("bytes"), 0) FROM "photo"
        WHERE "uploaded" AND NOT "hidden" AND "deleted_at" IS NULL)
      + (SELECT COALESCE(SUM("bytes"), 0) FROM "photo_upload" WHERE "status" = 'waiting')
    )::double precision AS "bytes"`;
  return rows[0]?.bytes ?? 0;
}

/**
 * Refuses an upload while the limit is already used up, before its body is read or its picture rendered. It takes no
 * lock, so uploads sent together can all pass it: {@link assertRoom} is what holds the limit.
 *
 * @param db - The database client.
 * @param env - The environment, for the limit.
 * @throws StorageFullError (409 `storage_full`) when nothing more fits.
 */
export async function refuseIfFull(db: Tx, env: Env = process.env): Promise<void> {
  const limit = storageLimit(env);
  if (limit !== null && (await uploadedBytes(db)) >= limit) throw new StorageFullError();
}

/**
 * Checks there's room for an upload, in the transaction that inserts its row. Without a limit it does nothing.
 *
 * Concurrency: uploads take the advisory lock in turn and hold it until they commit, so each one's count sees the last
 * one's row, and two can't both take the room left for one. That needs read committed, the default, where the count
 * reads afresh once the lock is held. Call it first in the transaction, before any row lock, so every upload locks in
 * the same order, and with the file already written, so no one waits on a disk while it's held.
 *
 * @param tx - The transaction, at read committed.
 * @param bytes - What the upload takes.
 * @param env - The environment, for the limit.
 * @throws StorageFullError (409 `storage_full`) when it would pass the limit; the caller then removes its files.
 *
 * Side effects: holds the advisory lock until the transaction ends.
 */
export async function assertRoom(tx: Tx, bytes: number, env: Env = process.env): Promise<void> {
  const limit = storageLimit(env);
  if (limit === null) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${STORAGE_LOCK}::bigint)`;
  if ((await uploadedBytes(tx)) + bytes > limit) throw new StorageFullError();
}
