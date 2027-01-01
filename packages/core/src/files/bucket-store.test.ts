// bucket-store.test.ts: the bucket does what every file store must (store.contract.ts), keeps removed files aside, tells
// nobody its settings, and shares a photo's row with the disk.

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { mediaKey } from "@app/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createS3Client } from "../integrations/s3/client";
import { S3Error } from "../integrations/s3/failure";
import { serveFakeS3, type FakeS3 } from "../integrations/s3/test-support";
import { bucketStore, diskOrBucket, getBucket, PhotosUnreachableError } from "./bucket-store";
import { diskStore } from "./disk-store";
import { photoStore } from "./photos";
import { photoFolder, photoName, uploadName } from "./store";
import { itKeepsFiles } from "./store.contract";
import { brokenDataDir, bucketEnv } from "./test-support";

const { error: logged } = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("../logger", () => ({ createLogger: () => ({ error: logged }) }));

const PHOTO = "0190f3a0-1234-7abc-8def-0123456789ab";
const DISPLAY = photoName(mediaKey(PHOTO, "display", "webp"));
const THUMB = photoName(mediaKey(PHOTO, "thumb", "webp"));
const UPLOAD = uploadName(`${PHOTO}.heic`);
const BYTES = Uint8Array.from([1, 2, 3, 4]);
const REFUSED = { status: 403, code: "AccessDenied" };

const fakes: FakeS3[] = [];
afterEach(async () => {
  for (const fake of fakes.splice(0)) await fake.close();
  logged.mockClear();
});

/**
 * An empty bucket of its own, and the store in it.
 *
 * @returns The fake and the store.
 */
async function bucket() {
  const fake = await serveFakeS3();
  fakes.push(fake);
  const client = createS3Client(fake.settings, { limits: { retryMs: 1, pauseMs: 0 } });
  return { fake, store: bucketStore(client, fake.settings.prefix) };
}

/**
 * A data directory of its own.
 *
 * @returns The environment naming it.
 */
const dataDir = async () => ({
  APP_DATA_DIR: await mkdtemp(path.join(tmpdir(), "lantern-bucket-")),
});

/**
 * A bucket nothing answers for any more.
 *
 * @returns The store.
 */
async function goneBucket() {
  const { fake, store } = await bucket();
  await fakes.pop()?.close();
  expect(fake.objects.size).toBe(0);
  return store;
}

describe("bucketStore", () => {
  itKeepsFiles({ empty: async () => (await bucket()).store, broken: goneBucket });

  it("PHO-2: names objects as the disk does, behind the install's prefix, with their type", async () => {
    const { fake, store } = await bucket();
    await store.write(DISPLAY, BYTES);
    await store.write(UPLOAD, BYTES);
    expect([...fake.objects].map(([key, { contentType }]) => [key, contentType])).toEqual([
      [`home/photos/${PHOTO}/${PHOTO}.display.webp`, "image/webp"],
      [`home/uploads/${PHOTO}.heic`, "image/heic"],
    ]);
  });

  it("PHO-2: keeps what's removed aside at the bucket's root, and what's discarded nowhere", async () => {
    const { fake, store } = await bucket();
    // More than a page of the listing holds.
    fake.pageSize = 1;
    for (const name of [DISPLAY, THUMB, UPLOAD]) await store.write(name, BYTES);
    await store.remove(photoFolder(PHOTO));
    await store.remove(UPLOAD);
    const kept = [DISPLAY, THUMB, UPLOAD].map((name) => `deleted/home/${name}`);
    expect([...fake.objects.keys()].sort()).toEqual([...kept].sort());

    await store.write(DISPLAY, BYTES);
    await store.discard(photoFolder(PHOTO));
    expect([...fake.objects.keys()].sort()).toEqual([...kept].sort());
  });

  // The other order would lose the only copy of a photo to a dropped connection.
  it("PHO-2: removes a photo only once its copy is made, and finishes on a second try", async () => {
    const { fake, store } = await bucket();
    await store.write(DISPLAY, BYTES);
    const key = `home/${DISPLAY}`;
    // Nothing to remove, but it lists the bucket, which only a store's first call does.
    await store.remove(THUMB);
    fake.failures.push(REFUSED);
    await expect(store.remove(DISPLAY)).rejects.toThrow(PhotosUnreachableError);
    expect([...fake.objects.keys()]).toEqual([key]);

    fake.failures.push(null, REFUSED);
    await expect(store.remove(DISPLAY)).rejects.toThrow(PhotosUnreachableError);
    expect([...fake.objects.keys()].sort()).toEqual([`deleted/${key}`, key]);

    await store.remove(DISPLAY);
    expect([...fake.objects.keys()]).toEqual([`deleted/${key}`]);
  });

  // As an APP_S3_ENDPOINT with the bucket's name in front answers, for every photo and for a listing.
  it("PHO-2: believes that a photo isn't there only from a bucket it has listed once", async () => {
    const { fake, store } = await bucket();
    const astray = { status: 404, code: "NoSuchKey" };
    const calls = [() => store.read(DISPLAY), () => store.readWhole(DISPLAY)];
    for (const call of calls) {
      fake.failures.push(astray, astray);
      await expect(call()).rejects.toThrow(PhotosUnreachableError);
    }
    const listings = () => fake.requests.filter(({ url }) => url.includes("list-type")).length;
    expect(listings()).toBe(calls.length);
    expect(await store.read(DISPLAY)).toBeNull();
    expect(await store.stat(DISPLAY)).toBeNull();
    expect(listings()).toBe(calls.length + 1);
  });

  // There, a copy finds the photo by its bucket's name and a delete finds nothing, so a removal would seem to work.
  it("PHO-2: removes nothing from a bucket it can't list", async () => {
    const { fake, store } = await bucket();
    for (const how of ["remove", "discard"] as const) {
      fake.failures.push({ status: 404, code: "NoSuchKey" });
      await expect(store[how](UPLOAD)).rejects.toThrow(PhotosUnreachableError);
    }
    expect(fake.requests.map(({ method }) => method)).toEqual(["GET", "GET"]);
  });

  // A child's screen, a linked household, and an error report all get the message.
  it("PHO-2: says nothing of the server's settings, and logs why once for each outage", async () => {
    const { fake, store } = await bucket();
    await store.write(DISPLAY, BYTES);
    for (let outage = 1; outage <= 2; outage += 1) {
      fake.failures.push(REFUSED, REFUSED);
      for (let i = 0; i < 2; i += 1) {
        const error: unknown = await store.read(DISPLAY).catch((thrown: unknown) => thrown);
        expect(error).toMatchObject({ kind: "unavailable", code: "photos_unreachable" });
        expect((error as Error).message).not.toMatch(/APP_|key|bucket/i);
        expect((error as Error).cause).toBeInstanceOf(S3Error);
      }
      expect(await store.stat(DISPLAY)).not.toBeNull();
      expect(logged).toHaveBeenCalledTimes(outage);
    }
  });

  // The queue asks for many waiting photos at once, each up to 25 MB and read whole.
  it("PHO-8: reads two originals at once, and lets one go that the browser left", async () => {
    const { fake, store } = await bucket();
    await store.write(UPLOAD, BYTES);
    await store.write(DISPLAY, BYTES);
    fake.failures.push("silence", "silence");
    const stuck = new AbortController();
    const waiting = new AbortController();
    const first = [1, 2].map(() => store.read(UPLOAD, { signal: stuck.signal }));
    const third = store.read(UPLOAD, { signal: waiting.signal });
    const asked = () => fake.requests.filter(({ method }) => method === "GET").length;
    await vi.waitFor(() => {
      expect(asked()).toBe(2);
    });
    await sleep(20);
    expect(asked()).toBe(2);
    // Renditions don't wait for them.
    expect(await store.readWhole(DISPLAY)).toEqual(BYTES);

    const left = new Error("The browser left.");
    waiting.abort(left);
    await expect(third).rejects.toBe(left);
    stuck.abort(left);
    for (const one of first) await expect(one).rejects.toBe(left);
    expect(await store.readWhole(UPLOAD)).toEqual(BYTES);
  });
});

describe("diskOrBucket", () => {
  itKeepsFiles({
    empty: async () => diskOrBucket(diskStore(await dataDir()), (await bucket()).store),
    broken: async () => diskOrBucket(diskStore(await brokenDataDir()), (await bucket()).store),
  });

  it("PHO-2: finds a file in either place, and asks the bucket nothing for one on the disk", async () => {
    const disk = diskStore(await dataDir());
    const { fake, store } = await bucket();
    const either = diskOrBucket(disk, store);
    await disk.write(THUMB, BYTES);
    expect(await either.readWhole(THUMB)).toEqual(BYTES);
    expect((await either.read(THUMB))?.status).toBe(200);
    expect((await either.stat(THUMB))?.size).toBe(4);
    expect(fake.requests).toEqual([]);

    await store.write(DISPLAY, BYTES);
    expect(await either.readWhole(DISPLAY)).toEqual(BYTES);
    expect(await either.read(DISPLAY)).toMatchObject({ status: 200, size: 4 });
    expect((await either.stat(DISPLAY))?.size).toBe(4);
  });

  it("PHO-2: removes a file from both places, and from one when the other fails, which it still tells", async () => {
    const disk = diskStore(await dataDir());
    const { fake, store } = await bucket();
    for (const one of [disk, store]) await one.write(DISPLAY, BYTES);
    fake.failures.push(REFUSED);
    await expect(diskOrBucket(disk, store).remove(photoFolder(PHOTO))).rejects.toThrow();
    expect(await disk.stat(DISPLAY)).toBeNull();
    await diskOrBucket(disk, store).remove(photoFolder(PHOTO));
    expect([...fake.objects.keys()]).toEqual([`deleted/home/${DISPLAY}`]);
  });
});

describe("photoStore", () => {
  it("PHO-2: has one client for the process, whoever asks", async () => {
    const { fake } = await bucket();
    const env = bucketEnv(fake.settings);
    expect(getBucket(env)).toBe(getBucket({ ...env }));
    expect(getBucket({})).toBeNull();
  });

  it("PHO-2: looks in the bucket for a local photo whose file is gone, but never for one kept elsewhere", async () => {
    const { fake, store } = await bucket();
    await store.write(DISPLAY, BYTES);
    const env = { ...(await dataDir()), ...bucketEnv(fake.settings) };
    for (const storage of ["local", "bucket"] as const) {
      expect(await photoStore(storage, env).readWhole(DISPLAY)).toEqual(BYTES);
    }
    const asked = fake.requests.length;
    for (const storage of ["immich", "linked"] as const) {
      expect(await photoStore(storage, env).readWhole(DISPLAY)).toBeNull();
    }
    expect(fake.requests).toHaveLength(asked);
  });

  // Someone who takes the settings away mustn't be told their photos are gone, nor an export leave them out.
  it("PHO-2: without a bucket set, shows one put back on the disk and calls no other missing", async () => {
    const env = await dataDir();
    const store = photoStore("bucket", env);
    await expect(store.read(DISPLAY)).rejects.toThrow(PhotosUnreachableError);
    await expect(store.stat(DISPLAY)).rejects.toThrow(PhotosUnreachableError);
    await diskStore(env).write(DISPLAY, BYTES);
    expect(await store.readWhole(DISPLAY)).toEqual(BYTES);
  });
});
