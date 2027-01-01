// move-to-bucket.int.test.ts: uploaded photos moving into a fake bucket, against a real database and disk: stopped after
// each step, changed meanwhile, met by other work, and refused by the bucket's mark. None may ever lose a photo.

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mediaKey, nowInstant, Temporal } from "@app/shared";
import { unzipSync } from "fflate";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../db";
import { fromInstant } from "../db/dates";
import { exportEverything } from "../export/export";
import type { Prisma } from "../generated/prisma/client";
import { uuidv7 } from "../ids";
import { serveFakeS3, type FakeS3 } from "../integrations/s3/test-support";
import type { Logger } from "../logger";
import { updatePhoto } from "../photos/library";
import { openMedia } from "../photos/media";
import { pictureFor } from "../photos/pictures";
import type { PictureAnswer } from "../photos/source";
import type { Principal } from "../principal";
import { approveUpload, declineUpload, runUploadApproval } from "../uploads/decide";
import { checkBucket } from "./bucket-check";
import { diskStore } from "./disk-store";
import { moveStatus, moveUploads, type MoveOutcome } from "./move-to-bucket";
import { photoStore, writePhotoFiles } from "./photos";
import { photoFolder, photoName, uploadName } from "./store";
import { bucketEnv } from "./test-support";

const db = getDb();
const START = Temporal.Instant.from("2031-03-12T08:00:00Z");
const MARKER = "home/lantern-household";
const OTHER_HOUSEHOLD = "0190f3a0-1234-7abc-8def-0123456789ab";
const REFUSED = { status: 403, code: "AccessDenied" };
/** What the move logs. */
const logged = vi.fn();
let admin: Principal;
let household = "";
let linkId = "";
let fake: FakeS3;

/** A photo of a test's: its id, its two keys, and their objects'. */
interface TestPhoto {
  readonly id: string;
  readonly keys: readonly [string, string];
  readonly objects: readonly [string, string];
}

// Each rendition's bytes are its own key, so a mix-up shows.
const bytesOf = (key: string) => new TextEncoder().encode(key);
const objectOf = (bytes: Uint8Array) => ({
  bytes,
  contentType: "image/webp",
  lastModified: nowInstant(),
});

/**
 * A photo on the disk.
 *
 * @param data - What its row says beyond a family photo someone uploaded.
 * @returns It.
 */
async function photo(data: Partial<Prisma.PhotoUncheckedCreateInput> = {}): Promise<TestPhoto> {
  const id = uuidv7();
  const keys = [mediaKey(id, "display", "webp"), mediaKey(id, "thumb", "webp")] as const;
  await writePhotoFiles(
    id,
    keys.map((key) => ({ key, bytes: bytesOf(key) })),
  );
  const [displayKey, thumbKey] = keys;
  await db.photo.create({
    data: {
      id,
      displayKey,
      thumbKey,
      source: "upload",
      uploaded: true,
      bytes: displayKey.length + thumbKey.length,
      ...data,
    },
  });
  return {
    id,
    keys,
    objects: [`home/photos/${id}/${displayKey}`, `home/photos/${id}/${thumbKey}`],
  };
}

/**
 * A relative's original on the disk, waiting for an adult.
 *
 * @param bytes - The file.
 * @param data - What else its row says.
 * @returns Its id, file, and object's key.
 */
async function original(
  bytes: Uint8Array,
  data: Partial<Prisma.PhotoUploadUncheckedCreateInput> = {},
): Promise<{ id: string; file: string; object: string }> {
  const id = uuidv7();
  const file = `${id}.jpg`;
  await diskStore().write(uploadName(file), bytes);
  const row = { id, linkId, file, mimeType: "image/jpeg", bytes: bytes.byteLength, ...data };
  await db.photoUpload.create({ data: row });
  return { id, file, object: `home/uploads/${file}` };
}

/**
 * Runs the move once.
 *
 * @param minutes - How long after the first run.
 * @returns What it did.
 */
const run = (minutes = 0): Promise<MoveOutcome> =>
  moveUploads(db, {
    clock: () => START.add({ minutes }),
    logger: { error: logged } as unknown as Logger,
  });

/**
 * What a photo shows now, asked for as a screen does.
 *
 * @param key - The media key.
 * @returns The bytes sent.
 */
async function shown(key: string): Promise<Uint8Array> {
  const picture = await openMedia(db, admin, key);
  return sent(await picture.answer(asked()));
}
const asked = () => ({ range: null, head: false, signal: new AbortController().signal });
const sent = async (answer: PictureAnswer) =>
  new Uint8Array(await new Response(answer.body).arrayBuffer());

/**
 * Checks that both of a photo's renditions show.
 *
 * @param of - The photo.
 */
async function expectShown(of: TestPhoto): Promise<void> {
  for (const key of of.keys) expect(await shown(key)).toEqual(bytesOf(key));
}

const rowOf = ({ id }: { id: string }) => db.photo.findUniqueOrThrow({ where: { id } });
const isOnDisk = async ({ keys }: TestPhoto) =>
  (await Promise.all(keys.map((key) => diskStore().stat(photoName(key))))).map(
    (info) => info !== null,
  );
// The bucket's keys but its mark.
const inBucket = () => [...fake.objects.keys()].filter((key) => key !== MARKER).sort();
const puts = () =>
  fake.requests.filter(
    ({ method, url, headers }) =>
      method === "PUT" && !url.endsWith("household") && headers["x-amz-copy-source"] === undefined,
  );

/**
 * Does something once, as a request arrives and before the bucket acts on it.
 *
 * @param method - The request's method.
 * @param key - The object's key.
 * @param act - What to do.
 * @param skip - How many such requests to let by first.
 */
function when(method: string, key: string, act: () => unknown, skip = 0): void {
  let left = skip;
  fake.before = async (request) => {
    if (request.method !== method || request.url !== `/fake-bucket/${key}`) return null;
    left -= 1;
    if (left >= 0) return null;
    fake.before = null;
    await act();
    return null;
  };
}

beforeAll(async () => {
  household = (await db.household.create({ data: { name: "Rivera", timezone: "UTC" } })).id;
  const jo = await db.member.create({ data: { name: "Jo", color: "coral", role: "admin" } });
  admin = { kind: "user", userId: "user-jo", memberId: jo.id, role: "admin" };
  linkId = (await db.uploadLink.create({ data: { name: "Nana", tokenHash: "hash" } })).id;
});

beforeEach(async () => {
  await db.photoUpload.deleteMany();
  await db.photo.deleteMany();
  await db.bucketMove.deleteMany();
  logged.mockClear();
  const data = await mkdtemp(path.join(tmpdir(), "lantern-move-"));
  fake = await serveFakeS3();
  vi.stubEnv("APP_DATA_DIR", data);
  for (const [name, value] of Object.entries(bucketEnv(fake.settings))) vi.stubEnv(name, value);
  return async () => {
    vi.unstubAllEnvs();
    await fake.close();
    await rm(data, { recursive: true, force: true });
  };
});

afterAll(async () => {
  await db.$disconnect();
});

describe("moving uploaded photos to the bucket", () => {
  it("PHO-2: puts a photo there, then its row, then lets the disk's copy go, and shows it throughout", async () => {
    const moving = await photo();
    // Someone opened it just before, and asks for its bytes only once it has gone from the disk.
    const early = await openMedia(db, admin, moving.keys[0]);
    expect(await run()).toBe("done");
    expect(inBucket()).toEqual([...moving.objects].sort());
    expect(fake.objects.get(moving.objects[0])).toMatchObject({
      bytes: bytesOf(moving.keys[0]),
      contentType: "image/webp",
    });
    expect((await rowOf(moving)).storage).toBe("bucket");
    // A request that read the row before can still be about to open the file.
    expect(await isOnDisk(moving)).toEqual([true, true]);
    await expectShown(moving);
    expect(await run()).toBe("idle");

    expect(await run(1)).toBe("done");
    expect(await isOnDisk(moving)).toEqual([false, false]);
    expect(await rowOf(moving)).toMatchObject({ storage: "bucket", moveAfter: null });
    await expectShown(moving);
    expect(await sent(await early.answer(asked()))).toEqual(bytesOf(moving.keys[0]));
    expect(await run(2)).toBe("idle");
    expect(new TextDecoder().decode(fake.objects.get(MARKER)?.bytes)).toBe(household);
  });

  it("PHO-2: moves only what people uploaded, and relatives' waiting originals, on the free plan too", async () => {
    vi.stubEnv("APP_PLAN", "free");
    const avatar = await photo({ source: "picture" });
    const cover = await photo({ source: "recipe" });
    const waiting = await original(bytesOf("waiting"));
    const stay = [
      await photo({ source: "recipe", uploaded: false }),
      await photo({ source: "picture", uploaded: false }),
      await photo({ source: "link", uploaded: false }),
      await photo({ source: "immich", sourceRef: "made-up", uploaded: false }),
      await photo({ status: "failed" }),
      await photo({ hidden: true }),
      await photo({ deletedAt: new Date() }),
    ];
    const approving = await original(bytesOf("approving"), { decidedAt: new Date() });
    await original(bytesOf("declined"), { status: "declined" });
    expect(await run()).toBe("done");
    expect(await run(1)).toBe("done");
    expect(inBucket()).toEqual([...avatar.objects, ...cover.objects, waiting.object].sort());
    for (const one of stay) {
      expect(await isOnDisk(one)).toEqual([true, true]);
      expect((await rowOf(one)).storage).toBe("local");
    }
    expect(await diskStore().stat(uploadName(waiting.file))).toBeNull();
    expect(await diskStore().stat(uploadName(approving.file))).not.toBeNull();
  });

  it("PHO-2: does nothing without a bucket, and asks it nothing with nothing to move", async () => {
    expect(await run()).toBe("idle");
    expect(fake.requests).toEqual([]);
    const moving = await photo();
    expect(await moveUploads(db, { env: {} })).toBe("off");
    expect((await rowOf(moving)).storage).toBe("local");
  });
});

describe("a move that stopped", () => {
  it("PHO-2: after one of two files, as the bucket went down, is finished by a later run", async () => {
    const moving = await photo();
    fake.before = ({ method, url }) =>
      method === "PUT" && url.includes(moving.keys[1]) ? REFUSED : null;
    expect(await run()).toBe("stopped");
    expect(inBucket()).toEqual([moving.objects[0]]);
    expect((await rowOf(moving)).storage).toBe("local");
    expect(await isOnDisk(moving)).toEqual([true, true]);
    await expectShown(moving);
    expect(await moveStatus(db)).toEqual({ waiting: 1, error: "s3_unauthorized" });

    fake.before = null;
    // A new photo needn't wait for the one that failed, only for the backoff.
    const next = await photo();
    expect(await run()).toBe("waiting");
    expect(await run(1)).toBe("done");
    expect((await rowOf(next)).storage).toBe("bucket");
    expect((await rowOf(moving)).storage).toBe("local");
    // The bucket answers again, so what's left is that one photo.
    expect(await moveStatus(db)).toEqual({ waiting: 1, error: "move_failed" });
    expect(await run(60)).toBe("done");
    expect(await run(61)).toBe("done");
    expect(await isOnDisk(moving)).toEqual([false, false]);
    await expectShown(moving);
    expect(await moveStatus(db)).toEqual({ waiting: 0, error: null });
  });

  it("PHO-2: after every file but before the row, is finished without sending them again", async () => {
    const moving = await photo();
    moving.keys.forEach((key, index) =>
      fake.objects.set(moving.objects[index] ?? "", objectOf(bytesOf(key))),
    );
    // The run that died had begun, so nobody else starts until it must be over.
    await db.bucketMove.create({ data: { nextRunAt: fromInstant(START.add({ minutes: 15 })) } });
    await expectShown(moving);
    expect(await run()).toBe("waiting");
    expect(await run(15)).toBe("done");
    expect(puts()).toEqual([]);
    expect((await rowOf(moving)).storage).toBe("bucket");
    await expectShown(moving);
  });

  it("PHO-2: between the disk's copy and the row's last change, is finished", async () => {
    const moving = await photo();
    await run();
    await diskStore().discard(uploadName(`${moving.id}.jpg`));
    await rm(path.join(process.env.APP_DATA_DIR ?? "", "photos", moving.id), { recursive: true });
    expect(await run(1)).toBe("done");
    expect((await rowOf(moving)).moveAfter).toBeNull();
    await expectShown(moving);
  });

  it("PHO-2: keeps the disk's copy when the bucket has lost its own, and sends it again", async () => {
    const moving = await photo();
    await run();
    fake.objects.delete(moving.objects[1]);
    fake.before = ({ method }) => (method === "PUT" ? { status: 400, code: "BadDigest" } : null);
    await run(1);
    expect(await isOnDisk(moving)).toEqual([true, true]);
    await expectShown(moving);
    fake.before = null;
    expect(await run(61)).toBe("done");
    expect(inBucket()).toEqual([...moving.objects].sort());
    expect(await isOnDisk(moving)).toEqual([false, false]);
  });
});

describe("a file the bucket didn't keep as it was", () => {
  // Changes an object between its write and the check of it.
  const spoil = (key: string, bytes: Uint8Array) => {
    when("HEAD", key, () => fake.objects.set(key, objectOf(bytes)), 1);
  };

  it("PHO-2: of another size or checksum keeps the photo on the disk, and the others move", async () => {
    for (const [encrypts, change, next] of [
      [false, (bytes: Uint8Array) => bytes.subarray(1), "bucket"],
      // Of the same size, either could be the damaged one, so neither is touched again.
      [false, (bytes: Uint8Array) => bytes.toReversed(), "local"],
      // Without an MD5 to go by, the bytes themselves are read back.
      [true, (bytes: Uint8Array) => bytes.toReversed(), "local"],
    ] as const) {
      fake.encrypts = encrypts;
      const bad = await photo();
      const good = await photo();
      spoil(bad.objects[1], change(bytesOf(bad.keys[1])));
      expect(await run()).toBe("done");
      expect((await rowOf(bad)).storage).toBe("local");
      expect(await isOnDisk(bad)).toEqual([true, true]);
      expect((await rowOf(good)).storage).toBe("bucket");
      expect(await moveStatus(db)).toEqual({ waiting: 1, error: "s3_bad_response" });
      // An hour on it's sent again where that can be right.
      expect(await run(60)).toBe("done");
      expect((await rowOf(bad)).storage).toBe(next);
      await expectShown(bad);
      if (next === "local") {
        expect(await moveStatus(db)).toEqual({ waiting: 1, error: "file_missing" });
        expect(await isOnDisk(bad)).toEqual([true, true]);
      }
      await db.photo.deleteMany();
    }
  });

  it("PHO-2: that's whole in the bucket is never replaced by a damaged one on the disk", async () => {
    const [broken, same] = [await photo(), await photo()];
    await run();
    await run(1);
    // An older database is restored, with a copy of data/photos that broke off: one file too short, one of zeros.
    await db.photo.updateMany({ data: { storage: "local" } });
    await diskStore().write(photoName(broken.keys[0]), bytesOf(broken.keys[0]).subarray(0, 5));
    await diskStore().write(photoName(broken.keys[1]), bytesOf(broken.keys[1]));
    await diskStore().write(photoName(same.keys[0]), new Uint8Array(same.keys[0].length));
    expect(await run(2)).toBe("done");
    expect(await run(3)).toBe("done");
    expect(inBucket()).toEqual([...broken.objects, ...same.objects].sort());
    for (const { keys, objects } of [broken, same]) {
      expect(fake.objects.get(objects[0])?.bytes).toEqual(bytesOf(keys[0]));
    }
    // The bucket's has the size the row says, so the short one goes and the photo is whole again.
    expect(await rowOf(broken)).toMatchObject({ storage: "bucket", moveAfter: null });
    await expectShown(broken);
    // Nothing tells the other's two copies apart, so both stay, and the admin is told.
    expect((await rowOf(same)).storage).toBe("local");
    expect(await moveStatus(db)).toEqual({ waiting: 1, error: "file_missing" });
  });

  it("PHO-2: that's too short on the disk stays there, as one still being copied back", async () => {
    const moving = await photo();
    const waiting = await original(bytesOf("a whole original"));
    await diskStore().write(photoName(moving.keys[0]), bytesOf(moving.keys[0]).subarray(0, 5));
    await diskStore().write(uploadName(waiting.file), bytesOf("a whole"));
    expect(await run()).toBe("done");
    expect(inBucket()).toEqual([]);
    expect(await isOnDisk(moving)).toEqual([true, true]);
    expect(await moveStatus(db)).toEqual({ waiting: 2, error: "file_missing" });
    await diskStore().write(photoName(moving.keys[0]), bytesOf(moving.keys[0]));
    await diskStore().write(uploadName(waiting.file), bytesOf("a whole original"));
    expect(await run(24 * 60)).toBe("done");
    expect(await moveStatus(db)).toEqual({ waiting: 0, error: null });
  });

  it("PHO-2: five times in a row is taken for the bucket's fault", async () => {
    for (let count = 0; count < 7; count += 1) await photo();
    fake.before = ({ method, url }) =>
      method === "PUT" && !url.endsWith("household") ? { status: 200 } : null;
    expect(await run()).toBe("stopped");
    expect(puts()).toHaveLength(5);
    expect(await run()).toBe("waiting");
  });
});

describe("a photo that can't move", () => {
  it("PHO-2: for want of its file, or a readable one, doesn't hold up the others", async () => {
    const lost = await photo();
    await rm(path.join(process.env.APP_DATA_DIR ?? "", "photos", lost.id), { recursive: true });
    // Without a size to go by, its file is opened.
    const broken = await photo({ bytes: null });
    const file = path.join(process.env.APP_DATA_DIR ?? "", photoName(broken.keys[0]));
    await rm(file);
    // A folder where the file goes: it's there, and can't be read.
    await mkdir(file);
    const good = await photo();
    expect(await run()).toBe("done");
    expect((await rowOf(good)).storage).toBe("bucket");
    expect(await moveStatus(db)).toEqual({ waiting: 2, error: "move_failed" });
    expect((await rowOf(lost)).moveAfter).toEqual(fromInstant(START.add({ hours: 24 })));
    await rm(file, { recursive: true });
    await writeFile(file, bytesOf(broken.keys[0]));
    expect(await run(60)).toBe("done");
    expect((await rowOf(broken)).storage).toBe("bucket");
  });

  it("PHO-2: is known to have moved when an older database says it hasn't", async () => {
    const moving = await photo();
    await run();
    await run(1);
    await db.photo.update({ where: { id: moving.id }, data: { storage: "local" } });
    await expectShown(moving);
    expect(await run(2)).toBe("done");
    expect((await rowOf(moving)).storage).toBe("bucket");
    await expectShown(moving);
  });
});

describe("a photo that changes while it moves", () => {
  it("PHO-4: hidden between its files doesn't come back, and waits under deleted/", async () => {
    const moving = await photo();
    when("PUT", moving.objects[1], () => updatePhoto(db, admin, moving.id, { hidden: true }));
    expect(await run()).toBe("done");
    expect(inBucket()).toEqual(moving.objects.map((key) => `deleted/${key}`).sort());
    expect(await isOnDisk(moving)).toEqual([false, false]);
    expect(await rowOf(moving)).toMatchObject({ hidden: true, storage: "local" });
    await expect(shown(moving.keys[0])).rejects.toThrow("no such picture");
    expect((await moveStatus(db)).error).toBeNull();
  });

  it("PHO-4: hidden before its last file is read, or between its two turns, goes the same way", async () => {
    const early = await photo();
    when("HEAD", early.objects[0], () => updatePhoto(db, admin, early.id, { hidden: true }));
    expect(await run()).toBe("done");
    const late = await photo();
    await run();
    await updatePhoto(db, admin, late.id, { hidden: true });
    expect(await run(1)).toBe("idle");
    expect(inBucket()).toEqual(
      [early.objects[0], ...late.objects].map((key) => `deleted/${key}`).sort(),
    );
    expect(await isOnDisk(late)).toEqual([false, false]);
    expect((await moveStatus(db)).error).toBeNull();
  });

  it("PHO-4: hidden during its second turn isn't put back in the bucket", async () => {
    const moving = await photo();
    await run();
    // Its last file has been read from the disk by then, and the bucket is about to be asked whether it has it.
    when("HEAD", moving.objects[1], () => updatePhoto(db, admin, moving.id, { hidden: true }));
    expect(await run(1)).toBe("done");
    expect(inBucket()).toEqual(moving.objects.map((key) => `deleted/${key}`).sort());
    expect(await isOnDisk(moving)).toEqual([false, false]);
  });

  it("PHO-4: hidden just as the bucket goes down stays hidden, and only stops the run", async () => {
    const moving = await photo();
    when("PUT", moving.objects[1], async () => {
      await updatePhoto(db, admin, moving.id, { hidden: true });
      // What's put aside then is the second file, which can't be.
      fake.before = ({ headers }) => (headers["x-amz-copy-source"] === undefined ? null : REFUSED);
    });
    expect(await run()).toBe("stopped");
    expect(await rowOf(moving)).toMatchObject({ hidden: true, storage: "local" });
    expect(inBucket()).toContain(`deleted/${moving.objects[0]}`);
    expect(await isOnDisk(moving)).toEqual([false, false]);
    fake.before = null;
    expect(await run(1)).toBe("idle");
  });

  it("PHO-2: whose row goes meanwhile, or that's declined, doesn't come back", async () => {
    const gone = await photo();
    when("PUT", gone.objects[1], () => db.photo.delete({ where: { id: gone.id } }));
    await run();
    const declined = await original(bytesOf("declined"));
    when("PUT", declined.object, () => declineUpload(db, admin, declined.id));
    await run();
    expect(inBucket()).toEqual(
      [...gone.objects, declined.object].map((key) => `deleted/${key}`).sort(),
    );
    expect(await diskStore().stat(uploadName(declined.file))).toBeNull();
  });

  it("PHO-8: an original approved meanwhile becomes its photo, and isn't left in the bucket", async () => {
    const jpeg = new Uint8Array(
      await sharp({ create: { width: 32, height: 24, channels: 3, background: "#3a7d6b" } })
        .jpeg()
        .toBuffer(),
    );
    const approve = async (id: string) => {
      await approveUpload(db, admin, id, { send: () => Promise.resolve(null) });
      const heicThread = new URL("file:///nonexistent/heic-thread.mjs");
      expect(await runUploadApproval(db, id, { heicThread })).toBe("approved");
    };
    // Before its row changes, and between the two turns.
    const first = await original(jpeg);
    when("PUT", first.object, () => approve(first.id));
    await run();
    const second = await original(jpeg);
    await run();
    await approve(second.id);
    expect(inBucket().filter((key) => key.includes("uploads/"))).toEqual(
      [first.object, second.object].map((key) => `deleted/${key}`).sort(),
    );
    for (const { file } of [first, second]) {
      expect(await diskStore().stat(uploadName(file))).toBeNull();
    }
    expect(await db.photo.count({ where: { source: "upload", status: "ready" } })).toBe(2);
  });

  it("PHO-8: an original whose approval is under way keeps its copy in the bucket, and moves if it fails", async () => {
    const waiting = await original(bytesOf("a photo Immich refuses"));
    const decide = (decidedAt: Date | null) =>
      db.photoUpload.update({ where: { id: waiting.id }, data: { decidedAt } });
    when("PUT", waiting.object, () => decide(new Date()));
    await run();
    expect(inBucket()).toEqual([waiting.object]);
    expect(await diskStore().stat(uploadName(waiting.file))).not.toBeNull();
    await decide(null);
    await run(1);
    const row = await db.photoUpload.findUniqueOrThrow({ where: { id: waiting.id } });
    expect(row.storage).toBe("bucket");
  });
});

describe("what goes on beside a move", () => {
  it("PHO-2: a file that goes between its size and its first byte comes from the bucket", async () => {
    const moving = await photo();
    await run();
    const store = photoStore("bucket");
    const [name] = moving.keys.map(photoName);
    if (name === undefined) throw new Error("No name.");
    const whole = await store.read(name);
    const part = await store.read(name, { range: { start: 2, end: 5 } });
    const nowhere = await store.read(name);
    await diskStore().discard(photoFolder(moving.id));
    const textOf = (read: typeof whole) =>
      new Response(read === null || read.status === 416 ? null : read.body).text();
    expect(await textOf(whole)).toBe(moving.keys[0]);
    expect(await textOf(part)).toBe(moving.keys[0].slice(2, 6));
    // With neither copy it's an error, never an empty picture.
    fake.objects.clear();
    await expect(textOf(nowhere)).rejects.toThrow("ENOENT");
  });

  it("PHO-1, OPS-1: a picture made from the photo, and an export begun before, both have all of it", async () => {
    const moving = await photo();
    const copies: string[] = [];
    const copy = async () => copies.push(await pictureFor(db, moving.id));
    const reader = (await exportEverything(db, admin)).stream.getReader();
    const chunks = [(await reader.read()).value ?? new Uint8Array()];
    when("HEAD", moving.objects[1], copy, 1);
    await run();
    when("HEAD", moving.objects[0], copy);
    await run(1);
    await copy();
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      chunks.push(next.value);
    }
    const files = unzipSync(Buffer.concat(chunks));
    for (const key of moving.keys) expect(files[photoName(key)]).toEqual(bytesOf(key));
    expect(copies).toHaveLength(3);
    for (const id of copies) {
      const picture = await rowOf({ id });
      expect(picture).toMatchObject({ storage: "local", uploaded: false });
      expect(await shown(picture.displayKey)).toEqual(bytesOf(moving.keys[0]));
    }
    expect(await run(2)).toBe("idle");
  });

  it("PHO-2: two runs at once don't both start, and one that outlives its claim harms nothing", async () => {
    const moving = await photo();
    expect((await Promise.all([run(), run()])).sort()).toEqual(["done", "waiting"]);
    expect(await run(1)).toBe("done");

    // A second run does everything while the first waits for its last check, as if the first had hung for an hour.
    const slow = await photo();
    when(
      "HEAD",
      slow.objects[1],
      async () => {
        await db.bucketMove.updateMany({ data: { nextRunAt: null } });
        expect(await run(60)).toBe("done");
        expect(await run(61)).toBe("done");
        expect(await isOnDisk(slow)).toEqual([false, false]);
      },
      1,
    );
    expect(await run(2)).toBe("done");
    expect(inBucket()).toEqual([...moving.objects, ...slow.objects].sort());
    for (const one of [moving, slow]) await expectShown(one);
  });
});

describe("the bucket's mark", () => {
  const stays = async (moving: TestPhoto, error: string) => {
    expect(await run()).toBe("stopped");
    expect(await moveStatus(db)).toEqual({ waiting: 1, error });
    expect(puts()).toEqual([]);
    expect(await isOnDisk(moving)).toEqual([true, true]);
  };

  it("PHO-2: of another household, or that isn't one, stops the move, and is left as it is", async () => {
    const moving = await photo();
    for (const [text, error] of [
      [OTHER_HOUSEHOLD, "bucket_other_household"],
      ["<html>", "bucket_marker_unreadable"],
      ["", "bucket_marker_unreadable"],
    ] as const) {
      await db.bucketMove.deleteMany();
      fake.objects.set(MARKER, objectOf(bytesOf(text)));
      await stays(moving, error);
      expect(fake.objects.get(MARKER)?.bytes).toEqual(bytesOf(text));
    }
  });

  it("PHO-2: that can't be read is never taken for none", async () => {
    const moving = await photo();
    fake.before = ({ method }) => (method === "GET" ? REFUSED : null);
    await stays(moving, "s3_unauthorized");
    await db.bucketMove.deleteMany();
    // An address with the bucket's name in front says every object is missing, and can't list.
    fake.before = ({ url }) => (url.includes("list-type") ? { status: 404 } : null);
    await stays(moving, "s3_bad_response");
    expect(fake.objects.size).toBe(0);
    await db.bucketMove.deleteMany();
    // Only the first read fails. Going on to write one would replace another household's on Garage.
    fake.objects.set(MARKER, objectOf(bytesOf(OTHER_HOUSEHOLD)));
    fake.before = ({ url }) => {
      if (!url.endsWith(MARKER)) return null;
      fake.before = null;
      return REFUSED;
    };
    await stays(moving, "s3_unauthorized");
    expect(fake.objects.get(MARKER)?.bytes).toEqual(bytesOf(OTHER_HOUSEHOLD));
  });

  it("PHO-2: that another household wrote at the same moment is believed over our own", async () => {
    const moving = await photo();
    // The next run reads it anew, and tells nobody of the same trouble twice.
    when("PUT", MARKER, () => fake.objects.set(MARKER, objectOf(bytesOf(OTHER_HOUSEHOLD))));
    await stays(moving, "bucket_other_household");
    expect(await run(1)).toBe("stopped");
    expect(await run(2)).toBe("waiting");
    expect(logged).toHaveBeenCalledTimes(1);
    fake.objects.set(MARKER, objectOf(bytesOf(household)));
    expect(await run(3)).toBe("done");
    expect(await moveStatus(db)).toEqual({ waiting: 0, error: null });
  });

  it("PHO-2: missing where none of the photos moved before are stops the move, and Lantern says so as it starts", async () => {
    const before = await photo();
    await run();
    await run(1);
    const first = fake;
    const moving = await photo();
    // Someone sets another bucket, and it's empty.
    fake = await serveFakeS3();
    try {
      for (const [name, value] of Object.entries(bucketEnv(fake.settings))) vi.stubEnv(name, value);
      expect(await run(2)).toBe("stopped");
      expect(await moveStatus(db)).toEqual({ waiting: 1, error: "bucket_photos_elsewhere" });
      expect(fake.objects.size).toBe(0);
      expect(await isOnDisk(moving)).toEqual([true, true]);
      logged.mockClear();
      await checkBucket(() => db, "start-worker", { error: logged } as unknown as Logger);
      expect(logged.mock.calls[0]?.[0]).toHaveProperty("err.code", "bucket_photos_elsewhere");
      // The photos were copied to it, without the mark.
      for (const key of before.objects) {
        const object = first.objects.get(key);
        if (object !== undefined) fake.objects.set(key, object);
      }
      expect(await run(3)).toBe("done");
      expect((await rowOf(moving)).storage).toBe("bucket");
      await expectShown(before);
      logged.mockClear();
      await checkBucket(() => db, "start-worker", { error: logged } as unknown as Logger);
      expect(logged).not.toHaveBeenCalled();
    } finally {
      await first.close();
    }
  });
});
