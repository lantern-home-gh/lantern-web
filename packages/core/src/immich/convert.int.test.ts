// convert.int.test.ts: photos and pictures stored here before the sync kept only a list, handed over to Immich by a
// real sync against the fake Immich, a real database, and real files: which go, which never do, and that no file does.

// A row changed wrongly here loses its only file a release later, so each kind of row that says it came from Immich
// without being there has a case. Every test starts with an empty library and a data directory of its own.

import { existsSync, readdirSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mediaKey, nowInstant, type Temporal } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../db";
import { fromInstant } from "../db/dates";
import type * as PhotoFiles from "../files/photos";
import { resolvePhotoPath, writePhotoFiles } from "../files/photos";
import { brokenDataDir } from "../files/test-support";
import type { Prisma } from "../generated/prisma/client";
import { uuidv7 } from "../ids";
import type { ImmichAsset } from "../integrations/immich/client";
import { fakeImmich, type FakeAsset } from "../integrations/immich/test-support";
import type { Logger } from "../logger";
import { updatePhoto } from "../photos/library";
import { pictureFor } from "../photos/pictures";
import type { Principal } from "../principal";
import { purgeDeleted } from "../purge/purge";
import { connectImmich, disconnectImmich, storedImmichClient } from "./connection";
import { convertStored } from "./convert";
import { syncImmich } from "./sync";

/** Runs after a photo's file is read, between the comparison of two files and the change it leads to. */
const reads = vi.hoisted(() => ({ after: null as ((name: string) => Promise<void>) | null }));
vi.mock("../files/photos", async (load) => {
  const real = await load<typeof PhotoFiles>();
  return {
    ...real,
    photoStore: (...args: Parameters<typeof real.photoStore>) => {
      const files = real.photoStore(...args);
      const readWhole: typeof files.readWhole = async (name) => {
        const bytes = await files.readWhole(name);
        await reads.after?.(name);
        return bytes;
      };
      return { ...files, readWhole };
    },
  };
});

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
const KEY = "immich-key";
const ALBUM = "0b6a3c8e-2f0d-4c1a-9a51-6f1e2d3c4b5a";
const immich = fakeImmich({ apiKey: KEY, albums: [{ id: ALBUM, name: "Garden" }] });
const deps = { fetch: immich.fetch, secret: SECRET };
const info = vi.fn();
const error = vi.fn();
const logger = { info, error, warn: vi.fn() } as unknown as Logger;
let admin: Principal = { kind: "anonymous" };
let env = { APP_DATA_DIR: "" };
let now: Temporal.Instant = nowInstant();

/**
 * Syncs, a minute after the last sync.
 *
 * @param where - The data directory; the test's own by default.
 * @returns What the sync did.
 */
function sync(where = env) {
  now = now.add({ minutes: 1 });
  return syncImmich(db, { ...deps, env: where, now, logger });
}

/**
 * Twelve bytes or more that no other word gives, for a file.
 *
 * @param word - The word.
 * @returns They.
 */
const fileOf = (word: string) => new TextEncoder().encode(word.padEnd(12, "."));

/**
 * A photo as the version before the list-only sync left it: its two files here, and its row in the Garden.
 *
 * @param assetId - Its asset in Immich, which also makes its files.
 * @param extra - Columns to change.
 * @returns Its id.
 */
async function store(
  assetId: string,
  extra: Partial<Prisma.PhotoUncheckedCreateInput> = {},
): Promise<string> {
  const id = uuidv7();
  const files = {
    display: mediaKey(id, "display", "webp"),
    thumb: mediaKey(id, "thumb", "webp"),
  };
  const [large, small] = [fileOf(`large ${assetId}`), fileOf(assetId)];
  await writePhotoFiles(
    id,
    [
      { key: files.display, bytes: large },
      { key: files.thumb, bytes: small },
    ],
    env,
  );
  const album = await db.album.findFirstOrThrow({ where: { immichAlbumId: ALBUM } });
  await db.photo.create({
    data: {
      id,
      source: "immich",
      sourceRef: assetId,
      sourceChecksum: `sum-${assetId}`,
      displayKey: files.display,
      thumbKey: files.thumb,
      width: 1920,
      height: 1440,
      displaySize: 1920,
      bytes: large.length + small.length,
      albums: { create: { albumId: album.id } },
      ...extra,
    },
  });
  return id;
}

/**
 * A picture copied from a stored photo, by the code that copies them, with its two times a moment apart.
 *
 * @param photoId - The photo.
 * @param extra - Columns to change.
 * @returns Its id.
 */
async function copyOf(
  photoId: string,
  extra: Prisma.PhotoUncheckedUpdateInput = {},
): Promise<string> {
  const id = await pictureFor(db, photoId, env);
  const sortedAt = fromInstant(now.subtract({ seconds: 1 }));
  await db.photo.update({
    where: { id },
    data: { createdAt: fromInstant(now), sortedAt, ...extra },
  });
  return id;
}

/**
 * Puts photos in the fake's Garden.
 *
 * @param assets - Their ids, or what else there is to say of them.
 */
function list(...assets: (string | Partial<FakeAsset>)[]) {
  immich.state.assets = assets.map((asset) => ({
    id: "",
    albumIds: [ALBUM],
    ...(typeof asset === "string" ? { id: asset } : asset),
  }));
}

/**
 * A photo's row.
 *
 * @param id - The photo.
 * @returns It.
 */
const rowOf = (id: string) => db.photo.findUniqueOrThrow({ where: { id } });

/**
 * Every file in the data directory.
 *
 * @returns Their paths, in order.
 */
const filesHere = () => readdirSync(env.APP_DATA_DIR, { recursive: true }).map(String).sort();

/**
 * A photo as Immich lists it, for a listing made by hand.
 *
 * @param id - The asset.
 * @param extra - Fields to change.
 * @returns Its entry.
 */
function entry(id: string, extra: Partial<ImmichAsset> = {}): [string, { asset: ImmichAsset }] {
  const asset: ImmichAsset = {
    id,
    kind: "image",
    durationMs: null,
    takenAt: now,
    caption: null,
    checksum: `sum-${id}`,
    fileChangedAt: now.subtract({ hours: 9_000 }),
    thumbhash: "hash",
    width: 4000,
    height: 3000,
    updatedAt: now.subtract({ hours: 48 }),
    ...extra,
  };
  return [id, { asset }];
}

/**
 * The client a sync makes.
 *
 * @param fetch - What answers; the fake by default.
 * @returns It.
 */
async function clientOf(fetch = immich.fetch) {
  const client = await storedImmichClient(db, { ...deps, fetch });
  if (client === null) throw new Error("Immich isn't connected");
  return client;
}

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const member = await db.member.create({ data: { name: "Alex", color: "coral", role: "admin" } });
  admin = { kind: "user", userId: "user-admin", memberId: member.id, role: "admin" };
});

beforeEach(async () => {
  env = { APP_DATA_DIR: await mkdtemp(path.join(tmpdir(), "lantern-convert-")) };
  await db.photo.deleteMany();
  await db.album.deleteMany();
  await db.album.create({ data: { name: "Garden", immichAlbumId: ALBUM } });
  Object.assign(immich.state, { assets: [], fail: null, lacks: [] });
  reads.after = null;
  await connectImmich(db, admin, { address: "http://immich.local:2283", apiKey: KEY }, deps);
  vi.clearAllMocks();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("photos stored here", () => {
  it("PHO-1: are Immich's to show after a sync finds them there, with every file still here", async () => {
    const rose = await store("rose");
    const film = await store("film", { kind: "video", durationMs: 12_000, bytes: 90 });
    const before = await rowOf(rose);
    const files = filesHere();
    list({ id: "rose", width: 4000, height: 3000 }, { id: "film", type: "VIDEO" });
    await db.immichServer.updateMany({ data: { videos: true } });
    expect(await sync()).toEqual({ outcome: "synced", added: 0, left: 0 });
    expect(await rowOf(rose)).toMatchObject({
      storage: "immich",
      status: "ready",
      width: 4000,
      height: 3000,
      // Its address is the same, and what its row says of the files stays as long as they do.
      displayKey: before.displayKey,
      thumbKey: before.thumbKey,
      bytes: 24,
      displaySize: 1920,
    });
    expect(await rowOf(film)).toMatchObject({ storage: "immich", bytes: 90 });
    expect(info).toHaveBeenCalledWith(
      { photos: 2, pictures: 0, photosLeft: 0, picturesKept: 0 },
      expect.any(String),
    );

    // Neither another sync nor the nightly purge has anything to do with them.
    const rows = await db.photo.findMany({ orderBy: { id: "asc" } });
    await sync();
    await purgeDeleted(db, { env, now: now.add({ hours: 48 }) });
    expect(await db.photo.findMany({ orderBy: { id: "asc" } })).toEqual(rows);
    expect(filesHere()).toEqual(files);
    expect(info).toHaveBeenCalledTimes(1);
  });

  it("PHO-1: stay files when nothing proves that Immich has them", async () => {
    const replaced = await store("replaced", { sourceChecksum: "sum-of-the-old-file" });
    const unread = await store("unread");
    const kept = {
      // The demo's photos, and uploads from before #653, have a made-up asset id and no checksum.
      "a made-up asset id": await store("made-up", { sourceRef: uuidv7(), sourceChecksum: null }),
      "no asset id": await store("none", { sourceRef: null, sourceChecksum: null }),
      "never listed by a sync": await store("unsynced", { sourceChecksum: null }),
      "an album that couldn't be read": unread,
      "a picture of it": await copyOf(unread),
      "a replaced file": replaced,
      "a picture of that": await copyOf(replaced),
      "no preview in Immich": await store("no-preview"),
      "a clip that may not be encoded": await store("new-clip", { kind: "video" }),
      "a hidden photo": await store("hidden", { hidden: true }),
      "one that left": await store("left", { deletedAt: fromInstant(now) }),
      "one that failed": await store("failed", { status: "failed", error: "corrupt" }),
      "a relative's": await store("relative", { source: "upload", uploaded: true }),
    };
    const sent = await store("sent");
    list("unsynced", "replaced", "no-preview", "hidden", "left", "failed", "relative", "sent");
    const rows = () => db.photo.findMany({ where: { id: { not: sent } }, orderBy: { id: "asc" } });
    const [before, files] = [await rows(), filesHere()];
    const listed = new Map([
      entry("unsynced"),
      entry("replaced"),
      entry("no-preview", { thumbhash: null }),
      entry("new-clip", { kind: "video", updatedAt: now }),
      entry("hidden"),
      entry("left"),
      entry("failed"),
      entry("relative"),
      entry("sent"),
    ]);
    await convertStored(db, await clientOf(), listed, { env, now, logger });
    expect((await rowOf(sent)).storage).toBe("immich");
    for (const [what, id] of Object.entries(kept)) {
      expect((await rowOf(id)).storage, what).toBe("local");
    }
    expect(await rows()).toEqual(before);
    expect(filesHere()).toEqual(files);
  });

  it("PHO-1: stay files while Immich is down, refuses the key, or hasn't sent a picture", async () => {
    const id = await store("rose");
    list("rose");
    for (const [fault, outcome] of [
      [{ fail: { path: "/albums", status: 503 } }, "failed"],
      [{ fail: { path: "/assets/", status: 503 } }, "failed"],
      [{ lacks: ["asset.view"] }, "failed"],
      // The photo went to the trash since the listing, say. That's nothing against the key, and the sync goes on.
      [{ fail: { path: "/assets/", status: 404 } }, "synced"],
    ] as const) {
      Object.assign(immich.state, { fail: null, lacks: [] }, fault);
      expect(await sync()).toMatchObject({ outcome });
      expect((await rowOf(id)).storage).toBe("local");
    }
  });

  // Immich keeps the two apart, so a failing disk can take one and leave the other.
  it("PHO-1: stay files while Immich sends only one of their two pictures", async () => {
    const ids = [await store("no-large"), await store("no-small")];
    ids.push(await copyOf(ids[0] ?? ""));
    const gone = new Uint8Array();
    list({ id: "no-large", preview: gone }, { id: "no-small", thumbnail: gone }, "kept");
    await store("kept");
    await sync();
    for (const id of ids) expect((await rowOf(id)).storage).toBe("local");
    list("no-large", "no-small", "kept");
    await sync();
    for (const id of ids) expect((await rowOf(id)).storage).toBe("immich");
  });

  // Immich after a failed disk, or restored from a backup without every file: it lists what it has lost, its hash and
  // checksum with it, and the file here is the only one.
  it("PHO-1: stay files while Immich lists them and can't send them", async () => {
    const lost = await store("lost");
    const picture = await copyOf(lost);
    const film = await store("film", { kind: "video", durationMs: 12_000 });
    const kept = await store("kept");
    await db.immichServer.updateMany({ data: { videos: true } });
    // The clip's picture is there and its file isn't.
    list("lost", { id: "film", type: "VIDEO", clip: new Uint8Array(24) }, "kept");
    immich.state.fail = { path: "/assets/lost/", status: 500 };
    await sync();
    expect((await rowOf(kept)).storage).toBe("immich");
    for (const id of [lost, picture, film]) expect((await rowOf(id)).storage).toBe("local");
    immich.state.fail = null;
    list("lost", { id: "film", type: "VIDEO" }, "kept");
    await sync();
    for (const id of [lost, picture, film]) expect((await rowOf(id)).storage).toBe("immich");
  });

  // An external library's checksum is the path's, so it's the same for another file saved there.
  it("PHO-1: stay files when the file in an external library changed after they were stored", async () => {
    const photo = await store("rose");
    const picture = await copyOf(photo);
    const { createdAt } = await rowOf(photo);
    list({ id: "rose", fileModifiedAt: new Date(createdAt.getTime() + 1).toISOString() });
    await sync();
    for (const id of [photo, picture]) expect((await rowOf(id)).storage).toBe("local");
    list({ id: "rose", fileModifiedAt: createdAt.toISOString() });
    await sync();
    for (const id of [photo, picture]) expect((await rowOf(id)).storage).toBe("immich");
  });

  it("PHO-1: are handed over some at a time, and none while Immich has stopped", async () => {
    const ids = Array.from({ length: 1_100 }, () => uuidv7());
    await db.photo.createMany({
      data: ids.map((id) => ({
        id,
        source: "immich" as const,
        sourceRef: id,
        sourceChecksum: `sum-${id}`,
        displayKey: mediaKey(id, "display", "webp"),
        thumbKey: mediaKey(id, "thumb", "webp"),
      })),
    });
    list(...ids);
    const listed = new Map(ids.map((id) => entry(id)));
    const client = await clientOf();
    immich.state.requests.length = 0;
    immich.state.fail = { path: "/assets/", status: 503 };
    await convertStored(db, client, listed, { env, now, logger });
    expect(immich.state.requests).toHaveLength(8);
    immich.state.fail = null;
    for (const count of [500, 1_000, 1_100]) {
      await convertStored(db, client, listed, { env, now, logger });
      expect(await db.photo.count({ where: { storage: "immich" } })).toBe(count);
    }
    expect(info).toHaveBeenCalledWith(
      { photos: 500, pictures: 0, photosLeft: 600, picturesKept: 0 },
      expect.any(String),
    );
  });

  it("PHO-1, PHO-4: lose their files as before when they're hidden, leave, or aren't used, or Immich is disconnected", async () => {
    const hidden = await store("rose");
    const left = await store("fern");
    const last = await store("ivy");
    // No member, routine, or reward uses it.
    const unused = await copyOf(last);
    list("rose", "fern", "ivy");
    await sync();
    const isHere = async (id: string) =>
      existsSync(path.dirname(resolvePhotoPath((await rowOf(id)).displayKey, env)));
    expect(await isHere(hidden)).toBe(true);
    await updatePhoto(db, admin, hidden, { hidden: true }, env);
    expect(await isHere(hidden)).toBe(false);
    list("rose", "ivy");
    expect(await isHere(left)).toBe(true);
    await sync();
    expect(await isHere(left)).toBe(false);
    const ofUnused = path.dirname(resolvePhotoPath((await rowOf(unused)).displayKey, env));
    expect((await rowOf(unused)).storage).toBe("immich");
    expect(existsSync(ofUnused)).toBe(true);
    await purgeDeleted(db, { env, now: now.add({ hours: 48 }) });
    expect(existsSync(ofUnused)).toBe(false);
    expect(await isHere(last)).toBe(true);
    await disconnectImmich(db, admin, env);
    expect(await isHere(last)).toBe(false);
  });
});

describe("pictures copied from them", () => {
  it("PHO-1: name the photo in Immich: a photo's, a clip's poster, and a photo made larger since", async () => {
    const clip = await store("film", { kind: "video", durationMs: 12_000 });
    const small = await store("fern");
    const copies = {
      rose: await copyOf(await store("rose")),
      film: await copyOf(clip),
      fern: await copyOf(small),
    };
    // A clip's size counts its video.
    await db.photo.update({ where: { id: clip }, data: { bytes: 5_000 } });
    // A larger screen had the photo made again (#664): a new row with the same thumbnail, the old one's files gone.
    await db.photo.update({ where: { id: small }, data: { deletedAt: fromInstant(now) } });
    const larger = await store("fern", { width: 3840, height: 2880, bytes: 32 });
    const { displayKey } = await rowOf(larger);
    await writePhotoFiles(larger, [{ key: displayKey, bytes: fileOf("much larger fern") }], env);
    await db.immichServer.updateMany({ data: { videos: true } });
    list({ id: "rose", width: 4000, height: 3000 }, { id: "film", type: "VIDEO" }, "fern");
    const before = await rowOf(copies.rose);
    const files = filesHere();
    await sync();
    for (const [assetId, id] of Object.entries(copies)) {
      expect(await rowOf(id), assetId).toMatchObject({
        source: "picture",
        storage: "immich",
        status: "ready",
        sourceRef: assetId,
        sourceChecksum: `sum-${assetId}`,
        bytes: 24,
      });
    }
    expect(await rowOf(copies.rose)).toMatchObject({
      thumbKey: before.thumbKey,
      displayKey: before.displayKey,
      width: 4000,
      height: 3000,
    });
    expect(filesHere()).toEqual(files);
    expect(info).toHaveBeenCalledWith(
      { photos: 3, pictures: 3, photosLeft: 0, picturesKept: 0 },
      expect.any(String),
    );
  });

  it("PHO-1: stay files when the file they came from isn't Immich's any more, or is gone here", async () => {
    // Replaced in Immich: the copy shows the old file, which is nowhere else now.
    const replaced = await copyOf(await store("rose"));
    // Hidden or taken out of its album, its files went, and equal sizes alone don't prove which photo it was.
    const gone = await store("fern");
    const departed = await copyOf(gone);
    await db.photo.update({ where: { id: gone }, data: { deletedAt: fromInstant(now) } });
    // Made larger so long ago that the purge has taken the row it was copied from: only the thumbnail is the same.
    const small = await store("moss");
    const unproved = await copyOf(small);
    await db.photo.update({ where: { id: small }, data: { bytes: 32, width: 3840, height: 2880 } });
    // Another photo with the picture's sizes, and other files.
    await store("ivy");
    list({ id: "rose", checksum: "sum-rose-2", thumbhash: "new" }, "ivy", "moss");
    await db.photo.updateMany({
      where: { sourceRef: "rose" },
      data: { sourceThumbhash: "old" },
    });
    await sync();
    for (const id of [replaced, departed, unproved]) {
      expect((await rowOf(id)).storage).toBe("local");
    }
    expect(info).toHaveBeenCalledWith(
      { photos: 2, pictures: 0, photosLeft: 0, picturesKept: 3 },
      expect.any(String),
    );
    // What had no match isn't read again at each sync: with no files to be had, one that looked would say so.
    await sync(await brokenDataDir());
    expect(error).not.toHaveBeenCalled();
  });

  // Someone sent Lantern the same small file that is in Immich, so the two were rendered alike, to the byte. It's still
  // theirs: deleting the photo in Immich mustn't take it.
  it("PHO-1: an uploaded avatar never names a photo, whatever its row says of uploads", async () => {
    const same = fromInstant(now);
    const size = { width: 1024, height: 768 };
    const photo = await store("rose", size);
    const upload = { createdAt: same, sortedAt: same };
    const marked = await copyOf(photo, { ...upload, uploaded: true });
    // The mark is enough, even with two times that would make another picture a copy.
    const markedApart = await copyOf(photo, { uploaded: true });
    const unmarked = await copyOf(photo, upload);
    // Told from an upload by each of the three things that can't be one.
    const before = new Date("2026-11-30T23:59:59.999Z");
    const older = await copyOf(photo, { createdAt: before, sortedAt: before });
    const apart = await copyOf(photo);
    const large = await copyOf(await store("fern"), upload);
    list("rose", "fern");
    await sync();
    for (const id of [marked, markedApart, unmarked]) {
      expect((await rowOf(id)).storage).toBe("local");
    }
    for (const id of [older, apart, large]) expect((await rowOf(id)).storage).toBe("immich");
  });

  it("PHO-1: stay files when their photo goes while Immich is asked for it, or as the two are compared", async () => {
    const ways = [
      ["hidden", (id: string) => updatePhoto(db, admin, id, { hidden: true }, env)],
      ["disconnected", () => disconnectImmich(db, admin, env)],
      [
        "connected to another Immich",
        async () => {
          await disconnectImmich(db, admin, env);
          await connectImmich(db, admin, { address: "http://new.local:2283", apiKey: KEY }, deps);
        },
      ],
    ] as const;
    for (const moment of ["asked", "compared"]) {
      for (const [how, go] of ways) {
        const what = `${how} while ${moment}`;
        await db.photo.deleteMany();
        await db.album.updateMany({ data: { deletedAt: null, immichAlbumId: ALBUM } });
        await connectImmich(db, admin, { address: "http://immich.local:2283", apiKey: KEY }, deps);
        const photo = await store("rose");
        const picture = await copyOf(photo);
        const file = (await rowOf(photo)).displayKey;
        list("rose");
        let gone = false;
        const goOnce = async () => {
          if (gone) return;
          gone = true;
          await go(photo);
        };
        const client = await clientOf(async (...args) => {
          if (moment === "asked") await goOnce();
          return immich.fetch(...args);
        });
        // The photo's larger file is the last one read.
        reads.after = async (name) => {
          if (moment === "compared" && file.endsWith(path.basename(name))) await goOnce();
        };
        await convertStored(db, client, new Map([entry("rose")]), { env, now, logger });
        reads.after = null;
        expect(gone, what).toBe(true);
        for (const id of [photo, picture]) expect((await rowOf(id)).storage, what).toBe("local");
        const kept = resolvePhotoPath((await rowOf(picture)).displayKey, env);
        expect(existsSync(kept), what).toBe(true);
      }
    }
    expect(error).not.toHaveBeenCalled();
  });

  it("PHO-1: keep everything as it is when the files can't be read, and the sync goes on", async () => {
    const photo = await store("rose");
    const picture = await copyOf(photo);
    list("rose", "new");
    expect(await sync(await brokenDataDir())).toMatchObject({ outcome: "synced", added: 1 });
    for (const id of [photo, picture]) expect((await rowOf(id)).storage).toBe("local");
    expect(error).toHaveBeenCalledTimes(1);
    await sync();
    for (const id of [photo, picture]) expect((await rowOf(id)).storage).toBe("immich");
  });
});
