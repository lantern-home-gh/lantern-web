// linked-photos.int.test.ts: the receiving side's fetch of a linked household's shared photos, against a real Postgres,
// the other household answered by a fake fetch.

// A waiting photo is fetched, signed with the time it's sent, and kept as this household's own in the linked album; a
// photo in two of the link's albums is kept once; a failure waits; a push that drops a photo, an unshare, and an unlink
// take its copy and files out; captions follow; and a photo dropped while it was being fetched leaves nothing behind.

process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { stat } from "node:fs/promises";
import { nowInstant } from "@app/shared";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { resolvePhotoPath } from "../files/photos";
import { placeholderPng } from "../images/placeholder";
import { linkPublicKey } from "./keys";
import { receiveSharedAlbum, receiveUnsharedAlbum } from "./albums";
import { fetchDueLinkedPhotos } from "./linked-photos";
import { receiveUnlink } from "./links";
import { LINK_HEADERS } from "./signing";

const db = getDb();
const SUMMER = "0190f3a0-0000-7000-8000-00000000a100";
const BEST = "0190f3a0-0000-7000-8000-00000000a200";
const BEACH = "0190f3a0-0000-7000-8000-00000000be01";
const PIER = "0190f3a0-0000-7000-8000-00000000be02";
const PEER_LINK = "0190f3a0-0000-7000-8000-0000000000aa";

/** The paths the other household was asked for, and what it does for each. */
const asked: { path: string; signed: boolean }[] = [];
let answer: (path: string) => Promise<Response> = () =>
  Promise.resolve(new Response(placeholderPng("photo", 64, 48)));

const fakeFetch: typeof fetch = (input, init) => {
  const { pathname } = new URL(input instanceof Request ? input.url : input);
  asked.push({ path: pathname, signed: new Headers(init?.headers).has(LINK_HEADERS.signature) });
  return answer(pathname);
};

let linkId = "";

/**
 * A push of the Summer album with the photos given, as the other household sends it.
 *
 * @param photos - Each photo's id and caption.
 * @returns The push.
 */
const summer = (photos: [string, string][]) => ({
  albumId: SUMMER,
  name: "Summer",
  photos: photos.map(([id, caption]) => ({
    id,
    caption,
    takenAt: nowInstant().subtract({ hours: 24 }),
    width: 64,
    height: 48,
  })),
});

/**
 * The live copies kept from the other household, by caption.
 *
 * @returns Each copy's caption and id.
 */
async function copies(): Promise<{ caption: string | null; id: string }[]> {
  return db.photo.findMany({
    where: { source: "linked", deletedAt: null },
    select: { caption: true, id: true },
    orderBy: { caption: "asc" },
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

beforeEach(async () => {
  asked.length = 0;
  answer = () => Promise.resolve(new Response(placeholderPng("photo", 64, 48)));
  await db.linkedPhoto.deleteMany();
  await db.albumPhoto.deleteMany();
  await db.album.deleteMany();
  await db.photo.deleteMany();
  await db.link.deleteMany();
  linkId = (
    await db.link.create({
      data: {
        peerLinkId: PEER_LINK,
        peerName: "Garcia",
        peerAddress: "http://a.local",
        peerPublicKey: await linkPublicKey(db),
      },
    })
  ).id;
  await receiveSharedAlbum(
    db,
    linkId,
    summer([
      [BEACH, "Beach"],
      [PIER, "Pier"],
    ]),
  );
});

afterAll(async () => {
  await db.$disconnect();
});

describe("fetchDueLinkedPhotos", () => {
  it("LNK-2: fetches each waiting photo, signed, and keeps it as this household's own in the linked album", async () => {
    expect(await fetchDueLinkedPhotos(db, { fetch: fakeFetch })).toEqual({ fetched: 2, failed: 0 });
    expect(asked.map((request) => request.path).sort()).toEqual([
      `/api/v1/links/media/${BEACH}`,
      `/api/v1/links/media/${PIER}`,
    ]);
    expect(asked.every((request) => request.signed)).toBe(true);

    const kept = await copies();
    expect(kept.map((photo) => photo.caption)).toEqual(["Beach", "Pier"]);
    const album = await db.album.findFirstOrThrow({ where: { linkId } });
    expect(album.name).toBe("Garcia's Summer");
    expect(await db.albumPhoto.count({ where: { albumId: album.id } })).toBe(2);
    for (const photo of kept) expect(await hasFile(photo.id)).toBe(true);
    expect(await db.linkedPhoto.count({ where: { photoId: null } })).toBe(0);

    // Nothing waits now.
    expect(await fetchDueLinkedPhotos(db, { fetch: fakeFetch })).toEqual({ fetched: 0, failed: 0 });
  });

  // #1377: requests were signed with the run's start, so those late in a long run were refused as stale.
  it("LNK-2: signs each fetch with the time it's sent, not the run's start", async () => {
    const runStart = nowInstant().add({ minutes: 1 });
    // The clock moves on as the run goes, as it does while slow photos download.
    const sendTimes = [runStart.add({ minutes: 3 }), runStart.add({ minutes: 6 })];
    const ticks = [...sendTimes];
    const signingClock = () => ticks.shift() ?? runStart;
    const stamps: number[] = [];
    const stamping: typeof fetch = (input, init) => {
      stamps.push(Number(new Headers(init?.headers).get(LINK_HEADERS.timestamp)));
      return fakeFetch(input, init);
    };
    await fetchDueLinkedPhotos(db, { fetch: stamping, now: runStart, signingClock });
    expect(stamps).toEqual(sendTimes.map((time) => time.epochMilliseconds));
  });

  // #1377: a photo the other household shares in two albums was fetched and stored once per album.
  it("LNK-2: keeps a photo in two of the link's albums once, in both, and leaves it in the one still listing it", async () => {
    await receiveSharedAlbum(db, linkId, {
      ...summer([[BEACH, "Beach"]]),
      albumId: BEST,
      name: "Best",
    });
    expect(await fetchDueLinkedPhotos(db, { fetch: fakeFetch })).toEqual({ fetched: 3, failed: 0 });
    expect(asked.filter((request) => request.path.endsWith(BEACH))).toHaveLength(1);
    const kept = await copies();
    expect(kept.map((photo) => photo.caption)).toEqual(["Beach", "Pier"]);
    const beach = kept[0]?.id ?? "";
    expect(await db.albumPhoto.count({ where: { photoId: beach } })).toBe(2);

    // Summer drops it: the copy stays, in Best alone, files too.
    await receiveSharedAlbum(db, linkId, summer([[PIER, "Pier"]]));
    expect((await copies()).map((photo) => photo.caption)).toEqual(["Beach", "Pier"]);
    const best = await db.album.findFirstOrThrow({ where: { linkId, linkedRemoteId: BEST } });
    expect(
      (await db.albumPhoto.findMany({ where: { photoId: beach } })).map((row) => row.albumId),
    ).toEqual([best.id]);
    expect(await hasFile(beach)).toBe(true);

    // Best is unshared: no album lists it, so it goes.
    await receiveUnsharedAlbum(db, linkId, BEST);
    expect((await copies()).map((photo) => photo.caption)).toEqual(["Pier"]);
    expect(await hasFile(beach)).toBe(false);
  });

  // The other household down mustn't be asked every minute.
  it("LNK-2: waits after a failed fetch", async () => {
    answer = () => Promise.resolve(new Response("down", { status: 503 }));
    const now = nowInstant();
    expect(await fetchDueLinkedPhotos(db, { fetch: fakeFetch, now })).toEqual({
      fetched: 0,
      failed: 2,
    });
    const row = await db.linkedPhoto.findFirstOrThrow({ where: { remoteId: BEACH } });
    expect(row.failures).toBe(1);
    expect(row.nextFetchAt.getTime()).toBe(now.add({ minutes: 15 }).epochMilliseconds);

    expect(
      await fetchDueLinkedPhotos(db, { fetch: fakeFetch, now: now.add({ minutes: 5 }) }),
    ).toEqual({ fetched: 0, failed: 0 });
    answer = () => Promise.resolve(new Response(placeholderPng("photo", 64, 48)));
    expect(
      await fetchDueLinkedPhotos(db, { fetch: fakeFetch, now: now.add({ minutes: 16 }) }),
    ).toEqual({ fetched: 2, failed: 0 });
  });

  it("LNK-2: counts something that isn't an image as a failure", async () => {
    answer = () => Promise.resolve(new Response("<html></html>"));
    expect(await fetchDueLinkedPhotos(db, { fetch: fakeFetch })).toEqual({ fetched: 0, failed: 2 });
    expect(await copies()).toEqual([]);
  });

  // The push may drop a photo while its fetch is under way; the copy mustn't outlive it.
  it("LNK-2: keeps nothing of a photo dropped while it was fetched", async () => {
    answer = async (path) => {
      if (path.endsWith(BEACH)) await db.linkedPhoto.deleteMany({ where: { remoteId: BEACH } });
      return new Response(placeholderPng("photo", 64, 48));
    };
    expect(await fetchDueLinkedPhotos(db, { fetch: fakeFetch })).toEqual({ fetched: 1, failed: 0 });
    expect((await copies()).map((photo) => photo.caption)).toEqual(["Pier"]);
    expect(await db.photo.count({ where: { source: "linked" } })).toBe(1);
  });
});

describe("photos leaving", () => {
  it("LNK-2: a push takes out a photo no longer listed, files too, and captions follow", async () => {
    await fetchDueLinkedPhotos(db, { fetch: fakeFetch });
    const [beach] = await copies();
    expect(beach?.caption).toBe("Beach");
    await receiveSharedAlbum(db, linkId, summer([[PIER, "The pier at dusk"]]));

    expect((await copies()).map((photo) => photo.caption)).toEqual(["The pier at dusk"]);
    expect(await hasFile(beach?.id ?? BEACH)).toBe(false);
  });

  it("LNK-2: unsharing and unlinking take the copies out, files too", async () => {
    await fetchDueLinkedPhotos(db, { fetch: fakeFetch });
    const kept = await copies();
    await receiveUnsharedAlbum(db, linkId, SUMMER);
    expect(await copies()).toEqual([]);
    for (const photo of kept) expect(await hasFile(photo.id)).toBe(false);

    await receiveSharedAlbum(db, linkId, summer([[BEACH, "Beach"]]));
    await fetchDueLinkedPhotos(db, { fetch: fakeFetch });
    expect(await copies()).toHaveLength(1);
    await receiveUnlink(db, linkId);
    expect(await copies()).toEqual([]);
  });
});
