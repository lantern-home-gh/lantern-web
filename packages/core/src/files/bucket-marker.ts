// bucket-marker.ts: whether the storage bucket is the household's own. An object in it holds the household's id, and the
// photos moved before must be there. Nothing is moved into or cleared out of any other.

// Two households given one bucket and folder by mistake would each see the other's photos as nobody's. The id is the
// household's rather than the server's, so a backup restored on a new server finds its own bucket. Demo households all
// have one id, so two of those aren't told apart (docs/decisions/2173-moving-uploads.md).

import type { Db } from "../db";
import { ConflictError } from "../errors";
import type { Bucket } from "./bucket-store";
import { photoName, uploadName, type StoredName } from "./store";

/** The mark's name, behind the install's prefix and beside `photos/` and `uploads/`, never in them. */
const MARKER = "lantern-household";

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;

/** How many of the photos moved last are looked for in a bucket: one may have been lost by itself. */
const LOOKED_FOR = 5;

const MESSAGES = {
  bucket_other_household:
    "The storage bucket belongs to another household's Lantern. Give this one a bucket of its own, or a folder of its own in it (APP_S3_PREFIX).",
  bucket_marker_unreadable: `Lantern can't tell whose the storage bucket is, since its ${MARKER} file isn't as Lantern wrote it.`,
  bucket_photos_elsewhere:
    "The photos Lantern moved before aren't in this storage bucket. Check APP_S3_ENDPOINT, APP_S3_BUCKET, and APP_S3_PREFIX.",
};

/** A bucket that isn't known to be this household's. Its message is for whoever runs the server. */
export class BucketMarkerError extends ConflictError {
  /**
   * Creates the error.
   *
   * @param code - Whether the mark is another household's or isn't one Lantern wrote, or the photos aren't there.
   */
  constructor(code: keyof typeof MESSAGES) {
    super(MESSAGES[code], code);
  }
}

/**
 * Reads a bucket's mark.
 *
 * @param bucket - The bucket.
 * @returns The household's id, or null only when the service says there's no mark.
 * @throws BucketMarkerError for one that holds something else; S3Error when it can't be read, which says nothing about
 *   whether there is one.
 */
async function readMarker(bucket: Bucket): Promise<string | null> {
  const read = await bucket.client.get(bucket.prefix + MARKER);
  if (read === null) return null;
  const id = read.status === 200 ? new TextDecoder().decode(read.bytes).trim() : "";
  if (!UUID.test(id)) throw new BucketMarkerError("bucket_marker_unreadable");
  return id;
}

/**
 * Whether a bucket is marked as this household's.
 *
 * @param bucket - The bucket.
 * @param householdId - This household's id.
 * @returns False when nobody has marked it, so Lantern has put nothing there.
 * @throws BucketMarkerError when it's another household's, or its mark can't be made out; S3Error when the bucket can't
 *   be asked.
 */
export async function isMarked(bucket: Bucket, householdId: string): Promise<boolean> {
  const owner = await readMarker(bucket);
  if (owner === null) {
    // With the bucket's name in front of APP_S3_ENDPOINT every object reads as missing, this one too, and only a listing
    // fails (docs/integrations/s3.md, "Errors").
    await bucket.client.list(bucket.prefix + MARKER);
    return false;
  }
  if (owner !== householdId) throw new BucketMarkerError("bucket_other_household");
  return true;
}

/**
 * Makes sure the bucket is this household's, marking it if nobody has. Done before every run that changes anything
 * there, since someone may have pointed a second Lantern at it since the last.
 *
 * Side effects: may write the mark.
 *
 * @param db - The database client.
 * @param bucket - The bucket.
 * @param householdId - This household's id.
 * @throws BucketMarkerError when it's another household's, its mark can't be made out, or it has no mark and none of the
 *   photos moved before; S3Error when the bucket can't be asked.
 */
export async function claimBucket(db: Db, bucket: Bucket, householdId: string): Promise<void> {
  if (await isMarked(bucket, householdId)) return;
  // No mark where photos were moved before: APP_S3_* names another bucket or folder now. Going on would leave half of
  // them in each, with nothing to say why the first half doesn't show.
  await assertHolds(bucket, await movedFiles(db));
  await writeMarker(bucket, householdId, { ifAbsent: true });
  // Read again rather than believed: Garage writes over another's mark, and a refused write may have met our own.
  if (!(await isMarked(bucket, householdId))) {
    throw new BucketMarkerError("bucket_marker_unreadable");
  }
}

/**
 * Some of the files that are in the bucket and nowhere else, as far as their rows say.
 *
 * @param db - The database client.
 * @returns The names of the newest few; none before anything has moved.
 */
export async function movedFiles(db: Db): Promise<StoredName[]> {
  const moved = { storage: "bucket", moveAfter: null } as const;
  const newest = { orderBy: { id: "desc" }, take: LOOKED_FOR } as const;
  const photos = await db.photo.findMany({
    where: { ...moved, hidden: false, deletedAt: null },
    ...newest,
  });
  const uploads = await db.photoUpload.findMany({
    where: { ...moved, status: "waiting" },
    ...newest,
  });
  return [
    ...photos.map(({ thumbKey }) => photoName(thumbKey)),
    ...uploads.map(({ file }) => uploadName(file)),
  ];
}

/**
 * Checks that a bucket is the one these files were moved to: that it has at least one of them.
 *
 * @param bucket - The bucket, which can be listed.
 * @param names - The files; with none there's nothing to tell by, and it passes.
 * @throws BucketMarkerError when it has none of them; S3Error when it can't be asked.
 */
export async function assertHolds(bucket: Bucket, names: readonly StoredName[]): Promise<void> {
  for (const name of names) {
    if ((await bucket.client.head(bucket.prefix + name)) !== null) return;
  }
  if (names.length > 0) throw new BucketMarkerError("bucket_photos_elsewhere");
}

/**
 * Marks a bucket as a household's.
 *
 * Side effects: writes the mark.
 *
 * @param bucket - The bucket.
 * @param householdId - The household's id.
 * @param options - How.
 * @param options.ifAbsent - Leaves a mark that's there. Without it the mark is replaced, which only a reset may do, to a
 *   bucket it has just checked is its own.
 */
export async function writeMarker(
  bucket: Bucket,
  householdId: string,
  options: { readonly ifAbsent?: boolean } = {},
): Promise<void> {
  const body = new TextEncoder().encode(householdId);
  await bucket.client.put(bucket.prefix + MARKER, body, "text/plain", options);
}
