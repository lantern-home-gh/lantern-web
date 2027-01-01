// sweep-bucket.ts: the nightly clean-up of the storage bucket: photo files there that the database has let go of are
// moved to deleted/, as the purge does for the ones on this server's disk.

// A photo in the bucket may have no other copy, and a database can be wrong: an older one restored, or one restored only
// in part. So everything is listed and looked up before anything moves, whether a file is somebody's is decided by its
// name alone and never by where a row says it is, and a run that finds more files unknown than can be explained moves
// none (docs/decisions/2190-bucket-clean-up.md).

import { Temporal } from "@app/shared";
import type { Db } from "../db";
import { S3Error } from "../integrations/s3/failure";
import { isMarked } from "./bucket-marker";
import { getBucket, type Bucket } from "./bucket-store";
import { removeAfterCommit } from "./removals";
import { photoFolder, photoName, uploadName, type StoredName } from "./store";

/** The job this is, for a report of files it couldn't move. */
const JOB = "sweep-bucket";

/** How old a file must be whose row let it go. One that was let go just now may be on its way out already. */
const KEEP = { hours: 24 } as const;

/**
 * How old a file must be that no row knows. This database may be the wrong one: an older backup, or a second server's,
 * such as an old computer still running after Lantern moved. After a day, the photos uploaded elsewhere would go a few
 * each night, and never be many at once. In a month they add up to {@link MOST_UNKNOWN}, and someone is told.
 */
const KEEP_UNKNOWN = { hours: 30 * 24 } as const;

/**
 * How many files no row knows a run accepts: five photos' two files each, or one in a hundred where that's more. They
 * should come only from a purge that met a bucket that was down, which is seldom more than a few.
 */
const MOST_UNKNOWN = { files: 10, share: 0.01 } as const;

/** Files moved in one run, two calls each, which ends well within the 15 minutes a job has. The rest go the next night. */
const MOST_MOVED = 500;

/** What the database says of a file: somebody's, let go by a row that's still there, or nothing. */
type Standing = "kept" | "let go" | "unknown";

/**
 * The name of a file Lantern put in the bucket.
 *
 * @param key - The object's key.
 * @param prefix - This install's prefix, which the key starts with.
 * @returns The name, or null for a key Lantern never writes, which is somebody else's file.
 */
function nameOf(key: string, prefix: string): StoredName | null {
  const name = key.slice(prefix.length);
  const file = fileOf(name);
  try {
    photoFolder(idOf(file));
    const made = name.startsWith("uploads/") ? uploadName(file) : photoName(file);
    return made === name ? made : null;
  } catch {
    return null;
  }
}

// A photo's key or an upload's file, as its row has it, and the id that either starts with.
const fileOf = (name: string) => name.slice(name.lastIndexOf("/") + 1);
const idOf = (file: string) => file.slice(0, 36);

/**
 * Looks files up in every row that could name them, by id and by name. A row's `storage` isn't asked: one in an older
 * database says `local` for a photo that has moved since, and the bucket has the only copy.
 *
 * @param db - The database client.
 * @param names - The files.
 * @returns What the database says of each. A photo deleted lately is kept, as on the disk, until the purge drops its row.
 */
async function lookUp(
  db: Db,
  names: readonly StoredName[],
): Promise<(name: StoredName) => Standing> {
  const files = names.map(fileOf);
  const ids = [...new Set(files.map(idOf))];
  const photos = await db.photo.findMany({
    where: {
      OR: [{ id: { in: ids } }, { displayKey: { in: files } }, { thumbKey: { in: files } }],
    },
    select: { id: true, displayKey: true, thumbKey: true, hidden: true },
  });
  const uploads = await db.photoUpload.findMany({
    where: { OR: [{ id: { in: ids } }, { file: { in: files } }] },
    select: { id: true, file: true, status: true },
  });
  const kept = new Set<string>();
  const letGo = new Set<string>();
  for (const { id, displayKey, thumbKey, hidden } of photos) {
    for (const name of [id, displayKey, thumbKey]) (hidden ? letGo : kept).add(name);
  }
  for (const { id, file, status } of uploads) {
    for (const name of [id, file]) (status === "waiting" ? kept : letGo).add(name);
  }
  return (name) => {
    const file = fileOf(name);
    const isIn = (rows: ReadonlySet<string>) => rows.has(idOf(file)) || rows.has(file);
    if (isIn(kept)) return "kept";
    return isIn(letGo) ? "let go" : "unknown";
  };
}

/** What a listing of the bucket found. */
interface Found {
  /** Lantern's own files there. */
  readonly listed: number;
  /** Those no row knows, however new. */
  readonly unknown: number;
  /** Those to move: nobody's, and old enough. {@link MOST_MOVED} at most, so a large bucket's names don't fill memory. */
  readonly strays: readonly StoredName[];
}

/**
 * Lists the household's files in the bucket, page by page, and looks each page up.
 *
 * @param db - The database client.
 * @param bucket - The bucket.
 * @returns What it found.
 * @throws S3Error when any page can't be read, or doesn't say what time it is there; the database's own error.
 */
async function findStrays(db: Db, bucket: Bucket): Promise<Found> {
  const strays: StoredName[] = [];
  let listed = 0;
  let unknown = 0;
  for (const area of ["photos/", "uploads/"]) {
    let after: string | undefined;
    do {
      const page = await bucket.client.list(bucket.prefix + area, after);
      if (page.at === null) throw new S3Error("s3_bad_response", "no date");
      const cutoff = page.at.subtract(KEEP);
      const cutoffUnknown = page.at.subtract(KEEP_UNKNOWN);
      const files = page.entries.flatMap(({ key, lastModified }) => {
        const name = nameOf(key, bucket.prefix);
        return name === null ? [] : [{ name, lastModified }];
      });
      const standingOf = await lookUp(
        db,
        files.map(({ name }) => name),
      );
      listed += files.length;
      for (const { name, lastModified } of files) {
        const standing = standingOf(name);
        if (standing === "unknown") unknown += 1;
        const before = standing === "unknown" ? cutoffUnknown : cutoff;
        const isOld = Temporal.Instant.compare(lastModified, before) <= 0;
        if (standing !== "kept" && isOld && strays.length < MOST_MOVED) strays.push(name);
      }
      after = page.next ?? undefined;
    } while (after !== undefined);
  }
  return { listed, unknown, strays };
}

/**
 * Moves the household's stray files in the storage bucket to `deleted/` (the worker's `sweep-bucket` job): ones no row
 * names, and ones of photos hidden and uploads decided while the bucket couldn't be reached. Nothing else there is
 * touched, such as the household's mark, another install's files, or ones Lantern doesn't write.
 *
 * It may stop anywhere: each file is copied and then deleted, and the next run starts afresh.
 *
 * Network calls: to the bucket. Side effects: moves objects there. Ones that can't be moved are logged and reported, and
 * stay until the next run.
 *
 * @param db - The database client.
 * @param env - The environment, for APP_S3_*.
 * @returns How many files went. None without a bucket, or in one nobody has marked: nothing has moved there yet.
 * @throws BucketMarkerError when the bucket is another household's, or its mark can't be made out; S3Error when any of
 *   it can't be read; Error when too many files are unknown. Nothing has moved then.
 */
export async function sweepBucket(
  db: Db,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<number> {
  const bucket = getBucket(env);
  const household = bucket && (await db.household.findFirst({ select: { id: true } }));
  if (bucket === null || household === null) return 0;
  if (!(await isMarked(bucket, household.id))) return 0;
  const { listed, unknown, strays } = await findStrays(db, bucket);
  // Even with nothing old enough to go: whoever can put a wrong database right should hear of it now, not in a month.
  // Not even one where more than half are unknown: most of a small household's photos would pass for a few strays.
  const most = unknown * 2 > listed ? 0 : Math.max(MOST_UNKNOWN.files, listed * MOST_UNKNOWN.share);
  if (unknown > most) {
    throw new Error(
      `The database knows nothing of ${String(unknown)} of the ${String(listed)} photo files in the storage bucket, so Lantern cleared none out. It may be an older backup, or another server may be using the bucket (docs/integrations/s3.md, "The nightly clean-up").`,
    );
  }
  let moved = 0;
  await removeAfterCommit(
    db,
    JOB,
    strays.map((name) => async () => {
      // Once more, just before: listing a large bucket takes a while, and so do the files before this one.
      if ((await lookUp(db, [name]))(name) === "kept") return;
      await bucket.store.remove(name);
      moved += 1;
    }),
  );
  return moved;
}
