// store.contract.ts: what every file store must do, as tests each store's own test file runs, so the callers can trust
// any of them alike.

import { mediaKey } from "@app/shared";
import { expect, it } from "vitest";
import { photoFolder, photoName, uploadName, type FileStore } from "./store";

const PHOTO = "0190f3a0-1234-7abc-8def-0123456789ab";
const OTHER = "0190f3a0-1234-7abc-8def-0123456789ac";
const DISPLAY = photoName(mediaKey(PHOTO, "display", "webp"));
const THUMB = photoName(mediaKey(PHOTO, "thumb", "webp"));
const OTHERS = photoName(mediaKey(OTHER, "thumb", "webp"));
const UPLOAD = uploadName(`${PHOTO}.jpg`);
// Larger than one read of a file (64 KB), so a stream takes several.
const BYTES = Uint8Array.from({ length: 150_000 }, (_, index) => index % 251);

/**
 * Whether what was read is the large file above, or a part of it. Vitest's own `toEqual` takes most of a second for so
 * many bytes, and a busy machine then runs out of a test's five.
 *
 * @param read - What was read.
 * @param bytes - What it should be.
 * @returns True when they're the same.
 */
function isSame(read: Uint8Array | null, bytes: Uint8Array = BYTES): boolean {
  return read !== null && Buffer.compare(read, bytes) === 0;
}

/** The stores a contract runs against. */
export interface StoreUnderTest {
  /** Makes an empty store. */
  readonly empty: () => Promise<FileStore>;
  /** Makes one that can't be got at: a disk that can't be read, a server that doesn't answer. */
  readonly broken: () => Promise<FileStore>;
}

/**
 * Reads a file's body, or a part's, from a store.
 *
 * @param store - The store.
 * @param range - What to ask for.
 * @returns What the store answered, its body read to the end.
 */
async function bodyOf(
  store: FileStore,
  range: Parameters<FileStore["read"]>[1] = {},
): Promise<Uint8Array> {
  const read = await store.read(DISPLAY, range);
  if (read === null || read.status === 416) throw new Error("Nothing was read.");
  return new Uint8Array(await new Response(read.body).arrayBuffer());
}

/**
 * Defines the tests, in the caller's `describe`.
 *
 * @param stores - Makes the stores to test.
 */
export function itKeepsFiles(stores: StoreUnderTest): void {
  const { empty, broken } = stores;
  it("reads back what was written, streamed or whole, with its size", async () => {
    const store = await empty();
    for (const name of [DISPLAY, UPLOAD]) {
      await store.write(name, BYTES);
      expect(isSame(await store.readWhole(name))).toBe(true);
      expect(await store.stat(name)).toMatchObject({ size: BYTES.length });
    }
    expect(await store.read(DISPLAY)).toMatchObject({ status: 200, size: BYTES.length });
    expect(isSame(await bodyOf(store))).toBe(true);
  });

  it("replaces a file written again, whose version then changes", async () => {
    const store = await empty();
    await store.write(DISPLAY, BYTES);
    const before = await store.stat(DISPLAY);
    await store.write(DISPLAY, Uint8Array.from([7, 7]));
    expect(await store.readWhole(DISPLAY)).toEqual(Uint8Array.from([7, 7]));
    const after = await store.stat(DISPLAY);
    expect(after?.size).toBe(2);
    expect(after?.version).not.toBe(before?.version);
  });

  it("reads the range asked for, and refuses one past the end", async () => {
    const store = await empty();
    await store.write(DISPLAY, BYTES);
    const size = BYTES.length;
    for (const [range, start, end] of [
      [{ start: 10, end: 19 }, 10, 19],
      [{ start: size - 5, end: null }, size - 5, size - 1],
      [{ start: size - 5, end: size * 2 }, size - 5, size - 1],
      [{ last: 3 }, size - 3, size - 1],
    ] as const) {
      expect(await store.read(DISPLAY, { range })).toMatchObject({ status: 206, start, end, size });
      expect(isSame(await bodyOf(store, { range }), BYTES.slice(start, end + 1))).toBe(true);
    }
    expect((await store.read(DISPLAY, { range: { start: size, end: null } }))?.status).toBe(416);
  });

  it("answers null for a file that isn't there, whatever else is", async () => {
    const store = await empty();
    for (const missing of [DISPLAY, UPLOAD]) {
      expect(await store.stat(missing)).toBeNull();
      expect(await store.read(missing)).toBeNull();
      expect(await store.readWhole(missing)).toBeNull();
    }
    await store.write(THUMB, BYTES);
    expect(await store.read(DISPLAY)).toBeNull();
  });

  // A photo's row, a place in an export, or a picture someone chose goes on the word "missing", so a fault mustn't say it.
  it("throws for a file it can't get at, and never calls it missing or removed", async () => {
    const store = await broken();
    await expect(store.write(DISPLAY, BYTES)).rejects.toThrow();
    await expect(store.stat(DISPLAY)).rejects.toThrow();
    await expect(store.read(DISPLAY)).rejects.toThrow();
    await expect(store.readWhole(DISPLAY)).rejects.toThrow();
    for (const target of [DISPLAY, photoFolder(PHOTO)]) {
      await expect(store.remove(target)).rejects.toThrow();
      await expect(store.discard(target)).rejects.toThrow();
    }
  });

  it.each(["remove", "discard"] as const)(
    "%ss a file or all of a photo, leaving every other, and can do it again",
    async (how) => {
      const store = await empty();
      for (const name of [DISPLAY, THUMB, OTHERS, UPLOAD]) await store.write(name, BYTES);
      for (let twice = 0; twice < 2; twice += 1) {
        await store[how](photoFolder(PHOTO));
        await store[how](UPLOAD);
      }
      for (const gone of [DISPLAY, THUMB, UPLOAD]) expect(await store.stat(gone)).toBeNull();
      expect(isSame(await store.readWhole(OTHERS))).toBe(true);
      await store[how](OTHERS);
      expect(await store.stat(OTHERS)).toBeNull();
    },
  );

  it("throws the reason of a request that has already left", async () => {
    const store = await empty();
    await store.write(DISPLAY, BYTES);
    const left = new Error("The browser left.");
    await expect(store.read(DISPLAY, { signal: AbortSignal.abort(left) })).rejects.toBe(left);
  });
}
