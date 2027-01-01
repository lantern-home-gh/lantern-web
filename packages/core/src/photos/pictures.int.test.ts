// pictures.int.test.ts: pictures chosen from the library, against a real database and data directory.

// A member's avatar, a routine step's picture, and a reward's are copied from a photo stored here, or name one Immich
// has, and are kept after the photo leaves the library, never in the library or an album, purged once nothing uses
// them, and refused to those who can't make the write. An avatar a member uploads is a picture too: set as it is, never
// in the library, and purged when nobody sets it. What becomes of Immich's own is in immich/pictures.int.test.ts.

import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { mediaKey, nowInstant } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "../db";
import { AttemptLimiter } from "../devices/elevation";
import { ForbiddenError } from "../errors";
import { removePhotoFiles, resolvePhotoPath, writePhotoFiles } from "../files/photos";
import { brokenDataDir } from "../files/test-support";
import { uuidv7 } from "../ids";
import { lockConnection } from "../immich/leave";
import { setOwnAvatar, updateMember } from "../members/members";
import type { Principal } from "../principal";
import { purgeDeleted } from "../purge/purge";
import { createRoutine } from "../routines/routines";
import { createReward, deleteReward } from "../rewards/rewards";
import { listAlbums } from "./albums";
import { listPhotos } from "./library";
import { pictureFor, uploadPicture } from "./pictures";

const db = getDb();
let admin: Principal = { kind: "anonymous" };
let child: Principal = { kind: "anonymous" };
let maya = "";
/** A display without a PIN: it may check lists off, but not make routines. */
const display: Principal = {
  kind: "device",
  deviceId: "display-1",
  permissions: { editEvents: true, editLists: true },
};

/**
 * A ready library photo from Immich, with its two renditions on disk.
 *
 * @returns Its id.
 */
async function libraryPhoto(): Promise<string> {
  const id = uuidv7();
  const displayKey = mediaKey(id, "display", "webp");
  const thumbKey = mediaKey(id, "thumb", "webp");
  await writePhotoFiles(id, [
    { key: displayKey, bytes: Uint8Array.from([1, 2, 3]) },
    { key: thumbKey, bytes: Uint8Array.from([4]) },
  ]);
  await db.photo.create({
    data: {
      id,
      source: "immich",
      sourceRef: `asset-${id}`,
      displayKey,
      thumbKey,
      width: 640,
      height: 480,
    },
  });
  return id;
}

/**
 * A ready library photo Immich has, with nothing stored here.
 *
 * Side effects: connects Immich if it isn't, in the database alone; nothing here asks it for anything.
 *
 * @returns Its id.
 */
async function immichPhoto(): Promise<string> {
  await db.immichServer.upsert({
    where: { singleton: true },
    create: {
      singleton: true,
      address: "http://immich.test",
      apiKeyEncrypted: "none",
      serverVersion: "3.3.5",
    },
    update: {},
  });
  const id = uuidv7();
  await db.photo.create({
    data: {
      id,
      source: "immich",
      storage: "immich",
      sourceRef: `asset-${id}`,
      sourceChecksum: `sum-${id}`,
      displayKey: mediaKey(id, "display", "webp"),
      thumbKey: mediaKey(id, "thumb", "webp"),
      width: 640,
      height: 480,
    },
  });
  return id;
}

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const jo = await db.member.create({ data: { name: "Jo", color: "coral", role: "admin" } });
  const kid = await db.member.create({ data: { name: "Maya", color: "lime", role: "child" } });
  maya = kid.id;
  admin = { kind: "user", userId: "user-jo", memberId: jo.id, role: "admin" };
  child = { kind: "user", userId: "user-maya", memberId: kid.id, role: "child" };
});

afterAll(async () => {
  await db.$disconnect();
});

describe("pictures", () => {
  it("PHO-1: copies a library photo as a picture, files and all, that stays when the photo leaves the library", async () => {
    const photo = await libraryPhoto();
    const member = await updateMember(db, admin, maya, { avatarPhotoId: photo });
    const picture = member.avatarPhotoId ?? "";
    expect(picture).not.toBe(photo);
    expect(member.avatarUrl).toBe(`/api/v1/media/${mediaKey(picture, "thumb", "webp")}`);
    const row = await db.photo.findUniqueOrThrow({ where: { id: picture } });
    expect(row).toMatchObject({
      source: "picture",
      status: "ready",
      width: 640,
      height: 480,
      bytes: 4,
    });
    // The photo leaves its albums, files and all: the picture keeps its own.
    await db.photo.update({ where: { id: photo }, data: { deletedAt: new Date() } });
    expect(existsSync(resolvePhotoPath(row.displayKey))).toBe(true);
    expect((await updateMember(db, admin, maya, { avatarPhotoId: picture })).avatarPhotoId).toBe(
      picture,
    );
  });

  it("PHO-1: names a photo Immich has, and stores nothing of it", async () => {
    const photo = await immichPhoto();
    const member = await updateMember(db, admin, maya, { avatarPhotoId: photo });
    const picture = member.avatarPhotoId ?? "";
    expect(picture).not.toBe(photo);
    expect(member.avatarUrl).toBe(`/api/v1/media/${mediaKey(picture, "thumb", "webp")}`);
    const row = await db.photo.findUniqueOrThrow({ where: { id: picture } });
    expect(row).toMatchObject({
      source: "picture",
      storage: "immich",
      sourceRef: `asset-${photo}`,
      sourceChecksum: `sum-${photo}`,
      status: "ready",
      width: 640,
      height: 480,
      bytes: null,
      uploaded: false,
    });
    expect(existsSync(dirname(resolvePhotoPath(row.displayKey)))).toBe(false);
    expect(await pictureFor(db, picture)).toBe(picture);
  });

  // The library shows such a photo from Immich, so it can be chosen there.
  it("PHO-1: names a stored photo whose files were lost, if a sync ever had it", async () => {
    await immichPhoto();
    const photo = await libraryPhoto();
    const sourceChecksum = "sum-lost";
    await db.photo.update({ where: { id: photo }, data: { sourceChecksum } });
    await removePhotoFiles(photo);
    const member = await updateMember(db, admin, maya, { avatarPhotoId: photo });
    expect(
      await db.photo.findUniqueOrThrow({ where: { id: member.avatarPhotoId ?? "" } }),
    ).toMatchObject({
      source: "picture",
      storage: "immich",
      sourceRef: `asset-${photo}`,
      sourceChecksum,
      bytes: null,
    });
    // Hiding deletes the files too, and a photo hidden since it was read isn't lost.
    const hidden = await libraryPhoto();
    await db.photo.update({ where: { id: hidden }, data: { sourceChecksum } });
    await removePhotoFiles(hidden);
    const stale = await db.photo.findUniqueOrThrow({ where: { id: hidden } });
    await db.photo.update({ where: { id: hidden }, data: { hidden: true } });
    const reading = vi.spyOn(db.photo, "findFirst").mockResolvedValueOnce(stale);
    await expect(pictureFor(db, hidden)).rejects.toMatchObject({ code: "unknown_photo" });
    reading.mockRestore();
  });

  it("PHO-1: refuses a photo Immich has when it's disconnected meanwhile, or its picture would never be marked", async () => {
    const photo = await immichPhoto();
    const before = await db.photo.count({ where: { source: "picture" } });
    let choosing: Promise<unknown> = Promise.resolve();
    await db.$transaction(async (tx) => {
      // As disconnecting does: the lock first, and the row gone as it commits.
      await lockConnection(tx, "update");
      choosing = pictureFor(db, photo).catch((error: unknown) => error);
      // Long enough for the write to have read the photo and be waiting for the lock.
      await new Promise((resolve) => {
        setTimeout(resolve, 200);
      });
      await tx.immichServer.deleteMany();
    });
    expect(await choosing).toMatchObject({ code: "unknown_photo" });
    expect(await db.photo.count({ where: { source: "picture" } })).toBe(before);
  });

  it("PHO-1, PHO-4: never shows a picture in the library or an album", async () => {
    const photo = await immichPhoto();
    const picture = await pictureFor(db, photo);
    const page = await listPhotos(db, admin, { limit: 100 });
    expect(page.photos.map((entry) => entry.id)).toContain(photo);
    expect(page.photos.map((entry) => entry.id)).not.toContain(picture);
    expect((await listAlbums(db, admin)).find((album) => album.kind === "recent")?.count).toBe(
      page.photos.length,
    );
  });

  // #1376: hiding deletes a photo's files, so a stale picker choosing a hidden photo got a 500 for the missing file.
  it("PHO-4: refuses a hidden photo, and one whose files went before they were copied", async () => {
    const hidden = await libraryPhoto();
    await db.photo.update({ where: { id: hidden }, data: { hidden: true } });
    const gone = await libraryPhoto();
    await removePhotoFiles(gone);
    for (const id of [hidden, gone]) {
      await expect(pictureFor(db, id)).rejects.toMatchObject({ code: "unknown_photo" });
    }
  });

  // Told "choose a photo from the library", nobody would look for a disk that can't be read.
  it("PHO-1: throws for a photo whose files can't be read, rather than calling it unknown", async () => {
    await expect(
      pictureFor(db, await libraryPhoto(), await brokenDataDir()),
    ).rejects.toHaveProperty("code", "ENOTDIR");
  });

  it("refuses a recipe's photo, a deleted one, and an unknown id", async () => {
    const recipe = uuidv7();
    await db.photo.create({
      data: {
        id: recipe,
        source: "recipe",
        displayKey: mediaKey(recipe, "display", "webp"),
        thumbKey: mediaKey(recipe, "thumb", "webp"),
      },
    });
    const deleted = await libraryPhoto();
    await db.photo.update({ where: { id: deleted }, data: { deletedAt: new Date() } });
    for (const id of [recipe, deleted, uuidv7()]) {
      await expect(pictureFor(db, id)).rejects.toMatchObject({ code: "unknown_photo" });
    }
  });

  it("MEM-1: lets only those who can make the write set a picture: no child's avatar, no display's routine", async () => {
    const photo = await libraryPhoto();
    await expect(updateMember(db, child, maya, { avatarPhotoId: photo })).rejects.toMatchObject({
      kind: "forbidden",
    });
    const routine = {
      memberId: maya,
      name: "Morning",
      windowStart: "07:00",
      windowEnd: "08:00",
      days: [1, 2, 3, 4, 5],
      points: 1,
      steps: [{ title: "Teeth", emoji: null, photoId: photo }],
    };
    await expect(createRoutine(db, display, routine)).rejects.toMatchObject({ kind: "forbidden" });
    const made = await createRoutine(db, admin, routine);
    expect(made.steps[0]?.photoUrl).toMatch(/^\/api\/v1\/media\//);
    expect(made.steps[0]?.photoId).not.toBe(photo);
  });

  it("PHO-1: purges a picture nothing uses after a day, and keeps one a member or a step uses", async () => {
    const unused = [
      await pictureFor(db, await libraryPhoto()),
      await pictureFor(db, await immichPhoto()),
    ];
    const used = (await db.member.findUniqueOrThrow({ where: { id: maya } })).avatarPhotoId;
    const later = (await import("@app/shared")).nowInstant().add({ hours: 25 });
    expect((await purgeDeleted(db, { now: later })).pictures).toBeGreaterThanOrEqual(2);
    expect(await db.photo.count({ where: { id: { in: unused } } })).toBe(0);
    expect(await db.photo.findUnique({ where: { id: used ?? "" } })).not.toBeNull();
    const stepPictures = await db.routineStep.findMany({ where: { photoId: { not: null } } });
    expect(stepPictures.length).toBeGreaterThan(0);
  });

  it("RWD-3: keeps a live reward's picture, and lets a deleted reward's go", async () => {
    const reward = await createReward(db, admin, {
      title: "Movie night",
      emoji: null,
      photoId: await libraryPhoto(),
      cost: 40,
      quantityRemaining: null,
      memberIds: [],
    });
    const picture = reward.photoId ?? "";
    expect(picture).not.toBe("");
    expect(reward.photoUrl).toBe(`/api/v1/media/${mediaKey(picture, "thumb", "webp")}`);
    const later = (await import("@app/shared")).nowInstant().add({ hours: 25 });
    await purgeDeleted(db, { now: later });
    expect(await db.photo.findUnique({ where: { id: picture } })).not.toBeNull();
    await deleteReward(db, admin, reward.id);
    await purgeDeleted(db, { now: later });
    expect(await db.photo.findUnique({ where: { id: picture } })).toBeNull();
  });
});

describe("uploaded pictures", () => {
  const TIMEOUT = 30_000;

  /**
   * A photo as a phone would send it: a JPEG larger than an avatar needs.
   *
   * @returns The body to upload.
   */
  const photoBody = async () =>
    new Response(
      new Uint8Array(
        await sharp({ create: { width: 2000, height: 1500, channels: 3, background: "#c87830" } })
          .jpeg()
          .toBuffer(),
      ),
    ).body;

  it(
    "PHO-1: keeps an upload as a picture, smaller than a library photo and never in the library, and sets it as it is",
    async () => {
      const uploaded = await uploadPicture(db, child, await photoBody());
      const row = await db.photo.findUniqueOrThrow({ where: { id: uploaded.id } });
      expect(row).toMatchObject({ source: "picture", status: "ready", width: 1024, height: 768 });
      expect(uploaded.url).toBe(`/api/v1/media/${row.thumbKey}`);
      expect(existsSync(resolvePhotoPath(row.displayKey))).toBe(true);
      expect(existsSync(resolvePhotoPath(row.thumbKey))).toBe(true);
      const library = await listPhotos(db, admin, { limit: 100 });
      expect(library.photos.map((photo) => photo.id)).not.toContain(uploaded.id);
      // pictureFor takes a picture as it is, so setting one copies nothing.
      const member = await setOwnAvatar(db, child, uploaded.id);
      expect(member).toMatchObject({ avatarPhotoId: uploaded.id, avatarUrl: uploaded.url });
    },
    TIMEOUT,
  );

  it(
    "PHO-1: purges an upload nobody set after a day, and keeps the one an avatar uses",
    async () => {
      const kept = await uploadPicture(db, child, await photoBody());
      await setOwnAvatar(db, child, kept.id);
      const unused = await uploadPicture(db, child, await photoBody());
      await purgeDeleted(db, { now: nowInstant().add({ hours: 25 }) });
      expect(await db.photo.findUnique({ where: { id: unused.id } })).toBeNull();
      expect(await db.photo.findUnique({ where: { id: kept.id } })).not.toBeNull();
    },
    TIMEOUT,
  );

  it("PHO-1: refuses a display, and a login past its hourly limit before reading what it sent", async () => {
    await expect(uploadPicture(db, display, await photoBody())).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    const limiter = new AttemptLimiter(1, 3600);
    const text = () => new Response("not a picture").body;
    await expect(uploadPicture(db, admin, text(), { limiter })).rejects.toMatchObject({
      code: "unsupported_file",
    });
    await expect(uploadPicture(db, admin, text(), { limiter })).rejects.toMatchObject({
      code: "too_many_uploads",
    });
  });
});
