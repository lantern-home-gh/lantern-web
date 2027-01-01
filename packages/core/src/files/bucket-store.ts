// bucket-store.ts: photo files in an S3-compatible bucket (APP_S3_*), named as they are on disk behind this install's
// prefix. Removed ones are kept aside under deleted/, which a rule of the bucket's own empties after 30 days.

// See docs/decisions/2172-uploads-in-a-bucket.md.

import { getS3Settings } from "../env";
import { UnavailableError } from "../errors";
import { createS3Client, type S3Client } from "../integrations/s3/client";
import { S3Error } from "../integrations/s3/failure";
import { createLogger } from "../logger";
import { Places } from "../net/places";
import type { FileBody, FileStore, ReadOptions, StoredFolder, StoredName } from "./store";

const logger = createLogger("files");

/** Where removed objects are kept aside: at the bucket's root, so that one rule covers every install in it. */
const DELETED = "deleted/";

/**
 * Relatives' originals read at once. Each is up to 25 MB, held whole in memory, and the queue of waiting photos asks for
 * many at once, so with the client's own 8 places they could take 200 MB of a hosted household's small process.
 * Renditions are a few hundred KB, and keep to the client's places.
 */
const ORIGINALS_AT_ONCE = 2;

/** The type each extension is stored as, for a person who opens the bucket. Lantern never sends one on. */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
  gif: "image/gif",
  avif: "image/avif",
  heic: "image/heic",
};

/**
 * Photo files that can't be got at now: the bucket doesn't answer, or its settings are gone. A 502, never a 404.
 *
 * SECURITY: children, relatives, and linked households may all be sent its message, so it has none of {@link S3Error}'s
 * words, which name the server's settings for whoever runs it. Those are its cause, and in the log.
 */
export class PhotosUnreachableError extends UnavailableError {
  /**
   * Creates the error.
   *
   * @param cause - Why, for the log; nothing when the bucket isn't set.
   */
  constructor(cause?: S3Error) {
    super("Lantern can't get to this photo right now. Try again later.", "photos_unreachable");
    if (cause !== undefined) this.cause = cause;
  }
}

/**
 * The store in a bucket.
 *
 * @param client - The bucket's client.
 * @param prefix - What this install's keys start with; empty, or with a slash at its end.
 * @returns The store. Objects are read whole, so a body is always bytes.
 *
 * Network calls: its calls' own, to the bucket. Side effects: writes and removes objects there; an error in the log once
 * for each outage, which every picture on every screen runs into.
 */
export function bucketStore(client: S3Client, prefix: string): FileStore {
  const originals = new Places(ORIGINALS_AT_ONCE);
  /** Why the bucket can't be got at, as last logged; null once it has answered. */
  let outage: string | null = null;

  const ask = async <T>(call: () => Promise<T>): Promise<T> => {
    try {
      const answer = await call();
      outage = null;
      return answer;
    } catch (error) {
      if (!(error instanceof S3Error)) throw error;
      if (outage !== error.code) logger.error({ err: error }, "Can't get to the storage bucket");
      outage = error.code;
      throw new PhotosUnreachableError(error);
    }
  };

  /** Whether the bucket has been listed, which an endpoint that only seems right can't do. */
  let listed = false;

  /**
   * Makes sure the service looks where Lantern means before its word is taken that an object isn't there, or has gone.
   * With the bucket's name in front of APP_S3_ENDPOINT it says every photo is missing, and an export would leave them all
   * out. Only a listing fails then, and one is enough.
   */
  const confirmPlace = async () => {
    if (!listed) await ask(() => client.list(prefix));
    listed = true;
  };

  const get = async (name: StoredName, options: ReadOptions = {}) => {
    const release = name.startsWith("uploads/")
      ? await originals.take(options.signal ?? new AbortController().signal)
      : null;
    try {
      const got = await ask(() => client.get(prefix + name, options));
      if (got === null) await confirmPlace();
      return got;
    } finally {
      release?.();
    }
  };

  const keysOf = async (target: StoredName | StoredFolder): Promise<string[]> => {
    if (!target.endsWith("/")) return [prefix + target];
    // A bucket has no folders, only keys that start alike. All are read before any goes, so no page shifts meanwhile.
    const keys: string[] = [];
    let after: string | undefined;
    do {
      const from = after;
      const page = await ask(() => client.list(prefix + target, from));
      keys.push(...page.entries.map(({ key }) => key));
      after = page.next ?? undefined;
    } while (after !== undefined);
    return keys;
  };

  return {
    write: async (name, bytes) => {
      const type = CONTENT_TYPES[name.slice(name.lastIndexOf(".") + 1)];
      await ask(() => client.put(prefix + name, bytes, type ?? "application/octet-stream"));
    },
    stat: async (name) => {
      const head = await ask(() => client.head(prefix + name));
      if (head === null) {
        await confirmPlace();
        return null;
      }
      // Without an MD5 (an encrypting service's) the size is all there is to tell by, and a name never gets new bytes.
      return { size: head.size, version: head.md5 ?? head.size.toString(16) };
    },
    read: async (name, options) => {
      const got = await get(name, options);
      if (got === null || got.status === 416) return got;
      const { bytes, ...read } = got;
      return { ...read, body: plain(bytes) };
    },
    readWhole: async (name) => {
      const got = await get(name);
      return got?.status === 200 ? plain(got.bytes) : null;
    },
    remove: async (target) => {
      // First, since a copy names its source whole: at such an address it's made, beside the wrong place, and the delete
      // then says the photo went, which it didn't.
      await confirmPlace();
      for (const key of await keysOf(target)) {
        // The copy first: stopped between the two, the photo is still where it was, and a second try finishes. One
        // that's already gone copies nothing, and its copy from before stays.
        if (await ask(() => client.copy(key, DELETED + key))) await ask(() => client.remove(key));
      }
    },
    discard: async (target) => {
      await confirmPlace();
      for (const key of await keysOf(target)) await ask(() => client.remove(key));
    },
  };
}

/**
 * The client's bytes as a plain array over the same memory. It gives a Buffer, and 25 MB isn't worth copying.
 *
 * @param bytes - What was read. Never over shared memory, which its type can't say.
 * @returns The same bytes.
 */
function plain(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength);
}

/** The bucket this install is set to use. */
export interface Bucket {
  readonly client: S3Client;
  /** What this install's keys start with. */
  readonly prefix: string;
  readonly store: FileStore;
}

/**
 * Clears this install's photos out of its bucket, for a reset to demo. They're kept aside under `deleted/` as any removed
 * photo is, so one reset by mistake can be put back. The caller has checked that the bucket is this household's.
 *
 * @param bucket - The bucket.
 * @throws PhotosUnreachableError when it can't be done; what had gone by then is gone.
 *
 * Side effects: moves every object under `photos/` and `uploads/`.
 */
export async function emptyBucket(bucket: Bucket): Promise<void> {
  // Whole areas, which no other caller can name (store.ts).
  for (const area of ["photos/", "uploads/"] as StoredFolder[]) {
    await bucket.store.remove(area);
  }
}

/** The bucket's key on `globalThis`. `Symbol.for` gives every copy of this module the same symbol. */
const SHARED_BUCKET = Symbol.for("@app/core/bucket");

/**
 * Where {@link getBucket} keeps it. NOTE: `globalThis`, as the database client is (db/index.ts): Next.js bundles parts
 * of the server separately, and a client for each would each allow its own number of calls at once.
 */
const holder = globalThis as typeof globalThis & {
  [SHARED_BUCKET]?: { readonly settings: string; readonly bucket: Bucket };
};

/**
 * The bucket uploaded photos may be in: one client for the process, so its limits are the process's.
 *
 * @param env - The environment, for APP_S3_*. Only a test's changes.
 * @returns The bucket, or null where none is set.
 * @throws Error for settings that are partly set or can't be right.
 */
export function getBucket(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Bucket | null {
  const settings = getS3Settings(env);
  if (settings === null) return null;
  const made = JSON.stringify(settings);
  const shared = holder[SHARED_BUCKET];
  if (shared?.settings === made) return shared.bucket;
  const client = createS3Client(settings);
  const { prefix } = settings;
  const bucket = { client, prefix, store: bucketStore(client, prefix) };
  holder[SHARED_BUCKET] = { settings: made, bucket };
  return bucket;
}

/**
 * Says a photo can't be got at, for every call about one in a bucket that isn't set any more.
 *
 * @returns Never: it rejects.
 */
const refuse = (): Promise<never> => Promise.reject(new PhotosUnreachableError());

/** The store for photos in a bucket while APP_S3_* is unset. Lantern can't say that one is missing, or removed. */
export const UNSET_BUCKET: FileStore = {
  write: refuse,
  stat: refuse,
  read: refuse,
  readWhole: refuse,
  remove: refuse,
  discard: refuse,
};

/**
 * A body that's taken from somewhere else if its file turns out to be gone as it's opened.
 *
 * @param body - The file's.
 * @param instead - Gives the other body, of the same bytes, or null when there's none.
 * @returns The stream, which opens nothing before it's read. Any other error, or one partway, goes on to its reader.
 */
function orElse(
  body: FileBody,
  instead: () => Promise<FileBody | null>,
): ReadableStream<Uint8Array> {
  const readerOf = (from: FileBody): ReadableStreamDefaultReader<Uint8Array> =>
    (from instanceof Uint8Array ? new Blob([from]).stream() : from).getReader();
  let reader = readerOf(body);
  let begun = false;
  return new ReadableStream<Uint8Array>(
    {
      pull: async (controller) => {
        const next = await reader.read().catch(async (error: unknown) => {
          const isGone = !begun && (error as NodeJS.ErrnoException).code === "ENOENT";
          const other = isGone ? await instead() : null;
          if (other === null) throw error;
          reader = readerOf(other);
          return reader.read();
        });
        begun = true;
        if (next.done) controller.close();
        else controller.enqueue(next.value);
      },
      cancel: (reason) => reader.cancel(reason),
    },
    { highWaterMark: 0 },
  );
}

/**
 * Two places a photo's files can be, as one store: the disk, and the bucket for what the disk hasn't got.
 *
 * The disk is asked first wherever the row says the files are. It costs next to nothing, a name's bytes are the same in
 * both, and so photos put back in `data/photos` show without the bucket.
 *
 * @param disk - The disk, where every new file is written.
 * @param bucket - The bucket, asked only for what isn't on the disk. What it throws is the answer then: the file may be
 *   there.
 * @returns The store. It removes a file from both, since a move or a restore can leave one in each.
 */
export function diskOrBucket(disk: FileStore, bucket: FileStore): FileStore {
  const inBoth = async (remove: (store: FileStore) => Promise<void>) => {
    const done = await Promise.allSettled([remove(disk), remove(bucket)]);
    const failed = done.find((one) => one.status === "rejected");
    if (failed !== undefined) throw failed.reason;
  };
  return {
    write: (name, bytes) => disk.write(name, bytes),
    stat: async (name) => (await disk.stat(name)) ?? bucket.stat(name),
    read: async (name, options) => {
      const read = await disk.read(name, options);
      if (read === null) return bucket.read(name, options);
      if (read.status === 416) return read;
      // The move may delete the file between its size and its first byte, for which the disk opens it.
      const instead = async () => {
        const moved = await bucket.read(name, options);
        return moved === null || moved.status === 416 ? null : moved.body;
      };
      return { ...read, body: orElse(read.body, instead) };
    },
    readWhole: async (name) => (await disk.readWhole(name)) ?? bucket.readWhole(name),
    remove: (target) => inBoth((store) => store.remove(target)),
    discard: (target) => inBoth((store) => store.discard(target)),
  };
}
