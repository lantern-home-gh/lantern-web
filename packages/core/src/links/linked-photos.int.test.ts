// linked-photos.int.test.ts: the photos a linked household's pushes list here, against a real Postgres: one row for
// each, ready at once, with nothing stored; and what hiding, leaving, unlinking, and coming back make of them.

// The pictures are never asked for here: live.int.test.ts does that. A copy stored by an older version is made by hand,
// as its worker left it: `local`, without its link, and named only by the album's `linked_photo` row.

process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { stat } from "node:fs/promises";
import { mediaKey, nowInstant, type ChangeNotice } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ChangeListener } from "../changes/listener";
import { getDb } from "../db";
import { resolvePhotoPath, writePhotoFiles } from "../files/photos";
import { brokenDataDir } from "../files/test-support";
import { uuidv7 } from "../ids";
import { createLogger } from "../logger";
import { listMembers, updateMember } from "../members/members";
import { listPhotos, updatePhoto } from "../photos/library";
import { pictureFor } from "../photos/pictures";
import type { Principal } from "../principal";
import { purgeDeleted } from "../purge/purge";
import { receiveSharedAlbum, receiveUnsharedAlbum } from "./albums";
import { lockLink } from "./linked-photos";
import { receiveUnlink } from "./links";

const db = getDb();
const SUMMER = "0190f3a0-0000-7000-8000-00000000a100";
const BEST = "0190f3a0-0000-7000-8000-00000000a200";
const BEACH = "0190f3a0-0000-7000-8000-00000000be01";
const PIER = "0190f3a0-0000-7000-8000-00000000be02";
const TAKEN = nowInstant().subtract({ hours: 24 });
const received: ChangeNotice[] = [];

let listener: ChangeListener;
let admin: Principal = { kind: "anonymous" };
let linkId = "";

/**
 * A link to the other household, as an accepted invitation leaves it.
 *
 * @returns This side's id for it.
 */
async function link(): Promise<string> {
  const { id } = await db.link.create({
    data: {
      peerLinkId: uuidv7(),
      peerName: "Garcia",
      peerAddress: "http://a.local",
      peerPublicKey: "A".repeat(43),
    },
  });
  return id;
}

/**
 * The other household pushes an album.
 *
 * @param photos - Each photo's id there and caption.
 * @param album - The album's id there.
 */
async function push(photos: readonly [string, string][], album = SUMMER): Promise<void> {
  await receiveSharedAlbum(db, linkId, {
    albumId: album,
    name: album === SUMMER ? "Summer" : "Best",
    photos: photos.map(([id, caption]) => ({
      id,
      caption,
      takenAt: TAKEN,
      width: 1600,
      height: 1200,
    })),
  });
}

/**
 * What the library shows.
 *
 * @returns Each photo's caption and id, by caption.
 */
async function shown(): Promise<{ caption: string | null; id: string }[]> {
  const { photos } = await listPhotos(db, admin, { limit: 100 });
  return photos
    .map(({ caption, id }) => ({ caption, id }))
    .sort((a, b) => (a.caption ?? "").localeCompare(b.caption ?? ""));
}

/**
 * The id here of a photo shown.
 *
 * @param caption - Its caption.
 * @returns The id.
 */
async function idOf(caption: string): Promise<string> {
  return (await shown()).find((photo) => photo.caption === caption)?.id ?? "";
}

/**
 * Makes a listed photo a copy an older version fetched: its files here, and nothing in its row about the link.
 *
 * @param id - The photo.
 */
async function asStoredCopy(id: string): Promise<void> {
  await writePhotoFiles(id, [
    { key: mediaKey(id, "display", "webp"), bytes: Uint8Array.from([1, 2, 3]) },
    { key: mediaKey(id, "thumb", "webp"), bytes: Uint8Array.from([4]) },
  ]);
  await db.photo.update({
    where: { id },
    data: {
      storage: "local",
      linkId: null,
      sourceRef: uuidv7(),
      bytes: 4,
      width: 640,
      height: 480,
    },
  });
}

/**
 * Whether a photo's display file is on disk.
 *
 * @param id - The photo.
 * @returns Whether it is.
 */
async function hasFile(id: string): Promise<boolean> {
  return (await stat(resolvePhotoPath(`${id}.display.webp`)).catch(() => null)) !== null;
}

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const jo = await db.member.create({ data: { name: "Jo", color: "coral", role: "admin" } });
  admin = { kind: "user", userId: "user-jo", memberId: jo.id, role: "admin" };
  listener = new ChangeListener({
    connectionString: String(process.env.DATABASE_URL),
    logger: createLogger("test"),
  });
  listener.subscribe({
    onChange: (notice) => {
      received.push(notice);
    },
    onReset: () => undefined,
  });
  await listener.start();
});

beforeEach(async () => {
  await db.linkedPhoto.deleteMany();
  await db.album.deleteMany();
  await db.photo.deleteMany();
  await db.link.deleteMany();
  linkId = await link();
  await push([
    [BEACH, "Beach"],
    [PIER, "Pier"],
  ]);
});

afterAll(async () => {
  await listener.stop();
  await db.$disconnect();
});

describe("a push", () => {
  it("LNK-2: shows each photo it lists at once, in the linked album, and stores nothing of them", async () => {
    expect((await shown()).map((photo) => photo.caption)).toEqual(["Beach", "Pier"]);
    const album = await db.album.findFirstOrThrow({ where: { linkId } });
    expect(album.name).toBe("Garcia's Summer");
    const rows = await db.photo.findMany({ where: { albums: { some: { albumId: album.id } } } });
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({
        source: "linked",
        storage: "linked",
        linkId,
        status: "ready",
        width: 1600,
        height: 1200,
        bytes: null,
        uploaded: false,
      });
      expect(row.sortedAt.getTime()).toBe(row.takenAt?.getTime());
      expect(await hasFile(row.id)).toBe(false);
    }
    expect(new Set(rows.map((row) => row.sourceRef))).toEqual(new Set([BEACH, PIER]));
    expect(await db.linkedPhoto.count({ where: { photoId: null } })).toBe(0);
  });

  it("LNK-2: follows a caption, and keeps the photo's row", async () => {
    const before = await idOf("Pier");
    await push([
      [BEACH, "Beach"],
      [PIER, "The pier at dusk"],
    ]);
    expect(await idOf("The pier at dusk")).toBe(before);
    expect(await shown()).toHaveLength(2);
  });

  it("LNK-2: keeps one row for a photo in two of the link's albums, until neither lists it", async () => {
    await push([[BEACH, "Beach"]], BEST);
    const beach = await idOf("Beach");
    expect(await db.albumPhoto.count({ where: { photoId: beach } })).toBe(2);

    await push([[PIER, "Pier"]]);
    const best = await db.album.findFirstOrThrow({ where: { linkId, linkedRemoteId: BEST } });
    expect(await db.albumPhoto.findMany({ where: { photoId: beach } })).toMatchObject([
      { albumId: best.id },
    ]);
    expect((await shown()).map((photo) => photo.caption)).toEqual(["Beach", "Pier"]);

    await receiveUnsharedAlbum(db, linkId, BEST);
    expect((await shown()).map((photo) => photo.caption)).toEqual(["Pier"]);
  });

  // Two of a link's pushes can arrive together, and each would add the photo both their albums have.
  it("LNK-2: adds a photo once when two albums with it arrive at the same time", async () => {
    await receiveUnsharedAlbum(db, linkId, SUMMER);
    await db.photo.deleteMany();
    await Promise.all([push([[BEACH, "Beach"]]), push([[BEACH, "Beach"]], BEST)]);
    expect(await db.photo.count({ where: { source: "linked" } })).toBe(1);
    expect(await db.albumPhoto.count()).toBe(2);
  });

  // The sharing household counts it as a failed push, and this one has nothing of its own to report.
  it("LNK-2: is refused once the households are unlinked, and leaves nothing", async () => {
    await receiveUnlink(db, linkId);
    await expect(push([[BEACH, "Beach"]])).rejects.toMatchObject({ name: "NotFoundError" });
    expect(await shown()).toEqual([]);
  });

  it("LNK-2: takes the most photos a push may list, one named twice among them", async () => {
    const many = Array.from({ length: 4998 }, (_, index): [string, string] => [
      uuidv7(),
      `Photo ${String(index)}`,
    ]);
    await push([...many, [BEACH, "Beach"], [BEACH.toUpperCase(), "Beach"]]);
    expect(await db.photo.count({ where: { source: "linked", deletedAt: null } })).toBe(4999);
    await push([[BEACH, "Beach"]]);
    expect((await shown()).map((photo) => photo.caption)).toEqual(["Beach"]);
  });
});

describe("a copy an older version stored", () => {
  it("LNK-2: becomes the other household's to show when a push lists it, and keeps its files for now", async () => {
    const beach = await idOf("Beach");
    await asStoredCopy(beach);
    await push([
      [BEACH, "Beach"],
      [PIER, "Pier"],
    ]);
    expect(await idOf("Beach")).toBe(beach);
    expect(await db.photo.findUniqueOrThrow({ where: { id: beach } })).toMatchObject({
      storage: "linked",
      linkId,
      sourceRef: BEACH,
      width: 1600,
      bytes: null,
    });
    expect(await hasFile(beach)).toBe(true);
  });

  it("LNK-2: leaves with its files when a push drops it", async () => {
    const beach = await idOf("Beach");
    await asStoredCopy(beach);
    await push([[PIER, "Pier"]]);
    expect((await shown()).map((photo) => photo.caption)).toEqual(["Pier"]);
    expect(await hasFile(beach)).toBe(false);
  });

  // Before #1377 a photo in two albums was fetched once for each, and both copies can still be there.
  it("LNK-2: is merged with a second copy of the same photo, hidden if either was", async () => {
    const beach = await idOf("Beach");
    await asStoredCopy(beach);
    await push([[BEACH, "Beach"]], BEST);
    const best = await db.album.findFirstOrThrow({ where: { linkedRemoteId: BEST } });
    const other = (await shown()).find((photo) => photo.id !== beach && photo.caption === "Beach");
    // The push claimed the copy, so the second is made by hand, hidden.
    expect(other).toBeUndefined();
    const second = uuidv7();
    await db.photo.create({
      data: {
        id: second,
        source: "linked",
        sourceRef: uuidv7(),
        displayKey: mediaKey(second, "display", "webp"),
        thumbKey: mediaKey(second, "thumb", "webp"),
        hidden: true,
        albums: { create: { albumId: best.id } },
      },
    });
    await db.linkedPhoto.updateMany({ where: { albumId: best.id }, data: { photoId: second } });
    await asStoredCopy(beach);

    await push([
      [BEACH, "Beach"],
      [PIER, "Pier"],
    ]);
    await push([[BEACH, "Beach"]], BEST);
    expect((await shown()).map((photo) => photo.caption)).toEqual(["Pier"]);
    expect(
      await db.photo.findMany({
        where: { source: "linked", sourceRef: BEACH },
        select: { id: true, hidden: true, deletedAt: true },
      }),
    ).toEqual([{ id: second, hidden: true, deletedAt: null }]);
  });

  // The album is gone by then, and a person who had it taken away must not be told that it failed.
  it("LNK-2: leaves even when its files can't be removed", async () => {
    await asStoredCopy(await idOf("Beach"));
    const before = process.env.APP_DATA_DIR;
    process.env.APP_DATA_DIR = (await brokenDataDir()).APP_DATA_DIR;
    try {
      await receiveUnsharedAlbum(db, linkId, SUMMER);
    } finally {
      process.env.APP_DATA_DIR = before;
    }
    expect(await shown()).toEqual([]);
  });
});

describe("a hidden photo", () => {
  // A row made anew each time the photo was listed again would forget that it was hidden.
  it("LNK-2, PHO-4: stays hidden however it leaves and comes back, and after the purge", async () => {
    const beach = await idOf("Beach");
    await updatePhoto(db, admin, beach, { hidden: true });
    const both: [string, string][] = [
      [BEACH, "Beach"],
      [PIER, "Pier"],
    ];
    const onlyPier = async () => {
      expect((await shown()).map((photo) => photo.caption)).toEqual(["Pier"]);
    };
    const sameRow = async () => {
      await onlyPier();
      expect(await db.photo.findUniqueOrThrow({ where: { id: beach } })).toMatchObject({
        hidden: true,
        deletedAt: null,
      });
    };
    await push([[PIER, "Pier"]]);
    await push(both);
    await sameRow();

    await push([[PIER, "Pier"]]);
    await purgeDeleted(db, { now: nowInstant().add({ hours: 24 * 40 }) });
    await push(both);
    await sameRow();

    await receiveUnsharedAlbum(db, linkId, SUMMER);
    await push(both);
    await sameRow();

    // Linked again, the other household has a new id here and the same photos.
    await receiveUnlink(db, linkId);
    await purgeDeleted(db, { now: nowInstant().add({ hours: 24 * 40 }) });
    linkId = await link();
    await push(both);
    await onlyPier();

    // Linked once more with the old link still there, as after a reset of the keys, when the other side can't be told.
    linkId = await link();
    await push(both);
    expect((await shown()).map((photo) => photo.caption)).toEqual(["Pier", "Pier"]);
  });

  // Only the album's row says which photo a stored copy is of, and each of these deletes it.
  it.each([
    ["dropped by a push", () => push([[PIER, "Pier"]])],
    ["unshared", () => receiveUnsharedAlbum(db, linkId, SUMMER)],
    [
      "unlinked",
      async () => {
        await receiveUnlink(db, linkId);
        linkId = await link();
      },
    ],
  ])("LNK-2, PHO-4: stays hidden when it was a stored copy, first %s", async (_, leave) => {
    const beach = await idOf("Beach");
    await asStoredCopy(beach);
    await updatePhoto(db, admin, beach, { hidden: true });
    await leave();
    await push([
      [BEACH, "Beach"],
      [PIER, "Pier"],
    ]);
    expect((await shown()).map((photo) => photo.caption)).toEqual(["Pier"]);
  });
});

describe("a picture chosen from a linked photo", () => {
  /**
   * The avatar's address, as the members' list gives it.
   *
   * @returns It, or null while there's none to show.
   */
  const avatar = async () => (await listMembers(db, admin))[0]?.avatarUrl ?? null;

  it("LNK-2: names the photo, goes when it's no longer listed, and comes back with it", async () => {
    const jo = admin.kind === "user" ? (admin.memberId ?? "") : "";
    const picture =
      (await updateMember(db, admin, jo, { avatarPhotoId: await idOf("Beach") })).avatarPhotoId ??
      "";
    const url = `/api/v1/media/${mediaKey(picture, "thumb", "webp")}`;
    expect(await db.photo.findUniqueOrThrow({ where: { id: picture } })).toMatchObject({
      source: "picture",
      storage: "linked",
      linkId,
      sourceRef: BEACH,
      bytes: null,
      uploaded: false,
    });
    expect(await avatar()).toBe(url);

    // Hiding it in the library leaves a picture alone, as with Immich's.
    await updatePhoto(db, admin, await idOf("Beach"), { hidden: true });
    await push([
      [BEACH, "Beach"],
      [PIER, "Pier"],
    ]);
    expect(await avatar()).toBe(url);

    received.length = 0;
    await push([[PIER, "Pier"]]);
    expect(await avatar()).toBeNull();
    await vi.waitFor(() => {
      expect(received.some(({ entities }) => entities.includes("member"))).toBe(true);
    });
    await push([[BEACH, "Beach"]]);
    expect(await avatar()).toBe(url);

    await receiveUnsharedAlbum(db, linkId, SUMMER);
    expect(await avatar()).toBeNull();
    await push([[BEACH, "Beach"]]);
    expect(await avatar()).toBe(url);

    // The database refuses to delete a link that a picture still shown names.
    await receiveUnlink(db, linkId);
    expect(await db.link.count()).toBe(0);
    expect(await avatar()).toBeNull();
    linkId = await link();
    await push([[BEACH, "Beach"]]);
    expect(await avatar()).toBe(url);
    expect(await db.photo.findUniqueOrThrow({ where: { id: picture } })).toMatchObject({ linkId });
  });

  it("LNK-2: is refused when the households are unlinked meanwhile, or nothing would ever mark it", async () => {
    const beach = await idOf("Beach");
    let choosing: Promise<unknown> = Promise.resolve();
    await db.$transaction(async (tx) => {
      await lockLink(tx, linkId, "update");
      choosing = pictureFor(db, beach).catch((error: unknown) => error);
      // Long enough for the write to have read the photo and be waiting for the lock.
      await new Promise((resolve) => {
        setTimeout(resolve, 200);
      });
      await tx.photo.updateMany({ data: { deletedAt: new Date() } });
      await tx.link.deleteMany();
    });
    expect(await choosing).toMatchObject({ code: "unknown_photo" });
    expect(await db.photo.count({ where: { source: "picture", linkId } })).toBe(0);
  });
});
