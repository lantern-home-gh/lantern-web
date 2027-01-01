// sync.int.test.ts: the Immich sync against the fake Immich, a real database, and a real data directory: photos arrive
// once, follow their albums, leave (an album unchosen too), and come back, and a failing server backs off.

// Every test builds on the last, as one household's Immich would change over a few days.

import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import {
  DEFAULT_DISPLAY_PERMISSIONS,
  MAX_PHOTO_BYTES,
  nowInstant,
  type Temporal,
} from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "../db";
import { reportScreen } from "../devices/devices";
import { fromInstant, toInstant } from "../db/dates";
import { resolvePhotoPath } from "../files/photos";
import { fakeImmich, type FakeAsset } from "../integrations/immich/test-support";
import { getIntegrationsStatus } from "../integrations/status";
import { listPhotos } from "../photos/library";
import type { Principal } from "../principal";
import { linkImmichAlbum, unlinkImmichAlbum } from "./albums";
import { connectImmich, disconnectImmich } from "./connection";
import { syncDueImmich, syncImmich, type ImmichSyncOptions } from "./sync";

const db = getDb();
const heicThread = new URL("../images/heic-thread.ts", import.meta.url);
const SECRET = "0123456789abcdef0123456789abcdef";
const KEY = "immich-key";
const CAMPING = "0b6a3c8e-2f0d-4c1a-9a51-6f1e2d3c4b5a";
const BEACH = "1c7b4d9f-3a1e-4d2b-8b62-7a2f3e4d5c6b";
const GARDEN = "4fae7a2c-6d4b-4a5e-9e95-ad5b6a7f8e9f";

const immich = fakeImmich({
  apiKey: KEY,
  albums: [
    { id: CAMPING, name: "Camping trip" },
    { id: BEACH, name: "Beach" },
  ],
});
let admin: Principal = { kind: "anonymous" };
let now: Temporal.Instant = nowInstant();
let camping = "";
let beach = "";

/**
 * A fixture's bytes.
 *
 * @param name - Its file name under images/fixtures.
 * @returns The bytes.
 */
const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../images/fixtures/${name}`, import.meta.url)));

/**
 * Syncs, a minute after the last sync.
 *
 * @param extra - Options besides the fake's fetch, the secret, and the HEIC thread.
 * @returns What the sync did.
 */
function sync(extra: Partial<ImmichSyncOptions> = {}) {
  now = now.add({ minutes: 1 });
  return syncImmich(db, { fetch: immich.fetch, secret: SECRET, heicThread, now, ...extra });
}

/**
 * Puts assets in the fake, replacing any with the same ids.
 *
 * @param assets - The assets.
 */
function put(...assets: FakeAsset[]) {
  const ids = new Set(assets.map((asset) => asset.id));
  immich.state.assets = [...immich.state.assets.filter((asset) => !ids.has(asset.id)), ...assets];
}

/**
 * Moves an asset in the fake to other albums, or to none, keeping the rest of it.
 *
 * @param id - The asset.
 * @param albumIds - Its albums now.
 */
function inAlbums(id: string, ...albumIds: string[]) {
  immich.state.assets = immich.state.assets.map((asset) =>
    asset.id === id ? { ...asset, albumIds } : asset,
  );
}

/**
 * The live Immich photo for an asset.
 *
 * @param assetId - The asset.
 * @returns Its row with its albums' ids, or null.
 */
async function photoOf(assetId: string) {
  const row = await db.photo.findFirst({
    where: { source: "immich", sourceRef: assetId, deletedAt: null },
    include: { albums: { select: { albumId: true } } },
  });
  return row === null ? null : { ...row, albumIds: row.albums.map((link) => link.albumId).sort() };
}

/**
 * A stored time as an instant.
 *
 * @param date - The column's value.
 * @returns The instant, or null.
 */
const instantOf = (date: Date | null) => (date === null ? null : toInstant(date));

/**
 * The image requests the fake has had.
 *
 * @returns Their paths.
 */
const imageRequests = () =>
  immich.state.requests.filter(
    (request) =>
      request.path.startsWith("/assets/") &&
      // Connecting asks for one thumbnail, to check the key, and the sync for none.
      !request.path.endsWith("?size=thumbnail"),
  );

beforeAll(async () => {
  await db.household.create({ data: { name: "Rivera", timezone: "Europe/London" } });
  const member = await db.member.create({ data: { name: "Alex", color: "coral", role: "admin" } });
  admin = { kind: "user", userId: "user-admin", memberId: member.id, role: "admin" };
  await connectImmich(
    db,
    admin,
    { address: "http://immich.local:2283", apiKey: KEY },
    { fetch: immich.fetch, secret: SECRET },
  );
  camping = (await db.album.create({ data: { name: "Camping", immichAlbumId: CAMPING } })).id;
  beach = (await db.album.create({ data: { name: "Beach", immichAlbumId: BEACH } })).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("syncImmich", () => {
  it("PHO-1, PHO-2: an album's photos arrive once, from their originals, with Immich's caption and date", async () => {
    put(
      {
        id: "jpeg",
        albumIds: [CAMPING],
        original: fixture("jpeg-orientation-6.jpg"),
        description: " Tent up ",
        fileCreatedAt: "2031-02-14T09:30:00.000Z",
      },
      {
        id: "heic",
        albumIds: [CAMPING],
        original: fixture("heic-rotated.heic"),
        mimeType: "image/heic",
      },
      { id: "png", albumIds: [CAMPING], original: fixture("png-plain.png"), mimeType: "image/png" },
      {
        id: "webp",
        albumIds: [CAMPING],
        original: fixture("webp-plain.webp"),
        mimeType: "image/webp",
      },
    );
    expect(await sync()).toEqual({
      outcome: "synced",
      added: 4,
      left: 0,
      remaining: 0,
      enlarged: 0,
      larger: 0,
    });
    expect(imageRequests().map((request) => request.path)).toEqual(
      ["jpeg", "heic", "png", "webp"].map((id) => `/assets/${id}/original`),
    );
    const jpeg = await photoOf("jpeg");
    expect(jpeg).toMatchObject({
      status: "ready",
      caption: "Tent up",
      albumIds: [camping],
      hidden: false,
      sourceChecksum: "sum-jpeg",
    });
    // Immich's date, not the one in the file's EXIF (2031-07-14).
    expect(jpeg?.takenAt?.toISOString()).toBe("2031-02-14T09:30:00.000Z");
    expect(jpeg?.sortedAt.toISOString()).toBe("2031-02-14T09:30:00.000Z");
    // The JPEG is 48×64 on its side; upright, it is 64×48, as every fixture is.
    for (const id of ["jpeg", "heic", "png", "webp"]) {
      const photo = await photoOf(id);
      expect([photo?.width, photo?.height]).toEqual([64, 48]);
      expect(existsSync(resolvePhotoPath(photo?.displayKey ?? ""))).toBe(true);
      expect(existsSync(resolvePhotoPath(photo?.thumbKey ?? ""))).toBe(true);
    }
    const server = await db.immichServer.findFirstOrThrow();
    expect(instantOf(server.lastSyncedAt)?.equals(now)).toBe(true);
    expect(toInstant(server.nextSyncAt).equals(now.add({ minutes: 15 }))).toBe(true);

    // A second sync downloads nothing and changes nothing.
    const ids = (await db.photo.findMany({ orderBy: { id: "asc" } })).map((photo) => photo.id);
    const requests = imageRequests().length;
    expect(await sync()).toEqual({
      outcome: "synced",
      added: 0,
      left: 0,
      remaining: 0,
      enlarged: 0,
      larger: 0,
    });
    expect(imageRequests()).toHaveLength(requests);
    expect((await db.photo.findMany({ orderBy: { id: "asc" } })).map((photo) => photo.id)).toEqual(
      ids,
    );
  });

  // PHO-2: Lantern renders an original it can read within the limits, and Immich's preview for anything else.
  it("PHO-2: a raw file, a panorama, and an original over 30 MB arrive as Immich's preview; an unreadable one fails alone", async () => {
    const preview = fixture("jpeg-orientation-6.jpg");
    put(
      { id: "unreadable", albumIds: [BEACH], bytes: new Uint8Array([1, 2, 3]) },
      {
        id: "huge",
        albumIds: [BEACH],
        original: new Uint8Array(MAX_PHOTO_BYTES + 1),
        preview,
      },
      {
        id: "broken",
        albumIds: [BEACH],
        mimeType: "image/heic",
        original: fixture("heic-truncated.heic"),
      },
      { id: "raw", albumIds: [BEACH], mimeType: "image/x-canon-cr2", preview },
      { id: "pano", albumIds: [BEACH], width: 20_000, height: 2_000, preview },
    );
    const before = imageRequests().length;
    expect(await sync()).toEqual({
      outcome: "synced",
      added: 3,
      left: 0,
      remaining: 0,
      enlarged: 0,
      larger: 0,
    });
    expect(await photoOf("unreadable")).toMatchObject({
      status: "failed",
      error: "unsupported",
      albumIds: [beach],
    });
    expect(await photoOf("broken")).toMatchObject({ status: "failed", error: "corrupt" });
    for (const id of ["huge", "raw", "pano"]) {
      expect(await photoOf(id)).toMatchObject({ status: "ready", width: 64, height: 48 });
    }
    // Never fetched: the raw file's and the panorama's originals, which Immich's own figures rule out.
    const asked = imageRequests()
      .slice(before)
      .map((request) => request.path);
    expect(
      asked.filter((path) => path.startsWith("/assets/raw/") || path.startsWith("/assets/pano/")),
    ).toEqual(["/assets/raw/thumbnail?size=preview", "/assets/pano/thumbnail?size=preview"]);
    // The unreadable original is tried once more, from its preview (#684), and then never again.
    const requests = imageRequests().length;
    await sync();
    expect(
      imageRequests()
        .slice(requests)
        .map((request) => request.path),
    ).toEqual(["/assets/broken/thumbnail?size=preview"]);
    await sync();
    expect(imageRequests()).toHaveLength(requests + 1);
    // Out of the fake and the database, so the counts below are unchanged.
    immich.state.assets = immich.state.assets.filter(
      (asset) => !["huge", "raw", "pano"].includes(asset.id),
    );
    await db.photo.deleteMany({ where: { sourceRef: { in: ["huge", "raw", "pano"] } } });
  });

  it("PHO-1: a photo in two albums is one photo in both, and leaves only once it is in neither", async () => {
    put({ id: "png", albumIds: [CAMPING, BEACH], original: fixture("png-plain.png") });
    const id = (await photoOf("png"))?.id;
    expect(await sync()).toMatchObject({ added: 0, left: 0 });
    expect(await photoOf("png")).toMatchObject({ id, albumIds: [camping, beach].sort() });

    put({ id: "png", albumIds: [BEACH], original: fixture("png-plain.png") });
    expect(await sync()).toMatchObject({ added: 0, left: 0 });
    expect(await photoOf("png")).toMatchObject({ id, albumIds: [beach] });

    // Removed from its last album, or trashed in Immich: it leaves, and its files go.
    put({ id: "png", albumIds: [] }, { id: "webp", albumIds: [CAMPING], isTrashed: true });
    expect(await sync()).toMatchObject({ added: 0, left: 2 });
    expect(await photoOf("png")).toBeNull();
    expect(await photoOf("webp")).toBeNull();
    const gone = await db.photo.findFirstOrThrow({ where: { id } });
    expect(gone.deletedAt).not.toBeNull();
    expect(existsSync(resolvePhotoPath(gone.displayKey))).toBe(false);
    expect(await db.albumPhoto.count({ where: { photoId: id } })).toBe(0);
  });

  // PHO-4: a hide is Lantern's own, and lasts however often the photo leaves and comes back; it deleted the photo's
  // files for good, so the photo is never downloaded again (#1209).
  it("PHO-1, PHO-4: a photo back in a chosen album returns as the same photo, still hidden, never downloaded", async () => {
    const id = (await photoOf("jpeg"))?.id ?? "";
    await db.photo.update({ where: { id }, data: { hidden: true } });
    const { displayKey } = await db.photo.findUniqueOrThrow({ where: { id } });
    // Taken out of its album in Immich, then put back.
    inAlbums("jpeg");
    expect(await sync()).toMatchObject({ left: 1 });
    expect(await photoOf("jpeg")).toBeNull();
    expect(existsSync(resolvePhotoPath(displayKey))).toBe(false);
    const requests = imageRequests().length;
    inAlbums("jpeg", CAMPING);
    expect(await sync()).toMatchObject({ added: 0, left: 0 });
    expect(await photoOf("jpeg")).toMatchObject({ id, hidden: true, albumIds: [camping] });
    expect(existsSync(resolvePhotoPath(displayKey))).toBe(false);
    expect(imageRequests()).toHaveLength(requests);

    // Its album unchosen, then chosen again: every photo in it comes back the same way, only the shown one downloaded.
    await db.album.update({ where: { id: camping }, data: { deletedAt: fromInstant(now) } });
    expect(await sync()).toMatchObject({ left: 2 });
    await db.album.update({ where: { id: camping }, data: { deletedAt: null } });
    expect(await sync()).toMatchObject({ added: 1, left: 0 });
    expect(await photoOf("jpeg")).toMatchObject({ id, hidden: true });
    expect(await photoOf("heic")).toMatchObject({ status: "ready", albumIds: [camping] });

    // However long ago it left, while its row is kept, the same row comes back.
    const png = await db.photo.findFirstOrThrow({ where: { sourceRef: "png" } });
    const old = now.subtract({ hours: 40 * 24 });
    await db.photo.update({ where: { id: png.id }, data: { deletedAt: fromInstant(old) } });
    put({ id: "png", albumIds: [CAMPING], original: fixture("png-plain.png") });
    expect(await sync()).toMatchObject({ added: 1 });
    expect((await photoOf("png"))?.id).toBe(png.id);
  });

  it("PHO-1: an original Immich can't send fails alone, is tried again after new photos, and arrives once it can", async () => {
    put(
      { id: "offline", albumIds: [CAMPING], original: fixture("png-plain.png") },
      { id: "fresh", albumIds: [CAMPING], original: fixture("webp-plain.webp") },
    );
    // A file in an external library that is offline answers 500, while Immich answers everything else.
    immich.state.fail = { path: "/assets/offline/original", status: 500 };
    expect(await sync()).toEqual({
      outcome: "synced",
      added: 1,
      left: 0,
      remaining: 0,
      enlarged: 0,
      larger: 0,
    });
    const id = (await photoOf("offline"))?.id;
    expect(await photoOf("offline")).toMatchObject({ status: "failed", error: "unavailable" });
    expect(await photoOf("fresh")).toMatchObject({ status: "ready" });
    expect(await db.immichServer.findFirstOrThrow()).toMatchObject({
      failures: 0,
      errorCode: null,
    });
    const { photos } = await listPhotos(db, admin, { limit: 100 });
    expect(photos.map((photo) => photo.id)).not.toContain(id);

    // A proxy's rate limit isn't a file too large. The next sync takes the new photo first, then tries again.
    immich.state.fail = { path: "/assets/offline/original", status: 429 };
    put({ id: "newer", albumIds: [CAMPING], original: fixture("webp-plain.webp") });
    const requests = imageRequests().length;
    expect(await sync()).toEqual({
      outcome: "synced",
      added: 1,
      left: 0,
      remaining: 0,
      enlarged: 0,
      larger: 0,
    });
    expect(
      imageRequests()
        .slice(requests)
        .map((request) => request.path),
    ).toEqual(["/assets/newer/original", "/assets/offline/original"]);
    expect(await photoOf("offline")).toMatchObject({ id, status: "failed", error: "unavailable" });

    immich.state.fail = null;
    expect(await sync()).toMatchObject({ outcome: "synced", added: 1 });
    expect(await photoOf("offline")).toMatchObject({ id, status: "ready", error: null, width: 64 });
  });

  it("PHO-1: Immich going away while photos download stops the sync and keeps nothing of the photo it was on", async () => {
    put({ id: "later", albumIds: [CAMPING], original: fixture("png-plain.png") });
    // The listing answers; from the first download on, nothing does.
    let away = false;
    const goingAway: typeof fetch = (input, init) => {
      away ||= (input instanceof Request ? input.url : input.toString()).includes("/assets/");
      return away ? Promise.reject(new TypeError("fetch failed")) : immich.fetch(input, init);
    };
    expect(await sync({ fetch: goingAway })).toEqual({
      outcome: "failed",
      added: 0,
      left: 0,
      remaining: 1,
      enlarged: 0,
      larger: 0,
    });
    expect(await photoOf("later")).toBeNull();
    expect(await db.immichServer.findFirstOrThrow()).toMatchObject({
      failures: 1,
      errorCode: "immich_unreachable",
    });
    expect(await sync()).toMatchObject({ outcome: "synced", added: 1 });
    expect(await photoOf("later")).toMatchObject({ status: "ready" });
  });

  it("PHO-1, OPS-3: an unreachable server backs off and shows its error, and removes nothing", async () => {
    const live = await db.photo.count({ where: { source: "immich", deletedAt: null } });
    put({ id: "heic", albumIds: [] });
    immich.state.fail = { path: "/albums", status: 503 };
    expect(await sync()).toEqual({
      outcome: "failed",
      added: 0,
      left: 0,
      remaining: 0,
      enlarged: 0,
      larger: 0,
    });
    let server = await db.immichServer.findFirstOrThrow();
    expect(server).toMatchObject({ failures: 1, errorCode: "immich_unreachable" });
    expect(toInstant(server.nextSyncAt).equals(now.add({ minutes: 15 }))).toBe(true);
    expect((await getIntegrationsStatus(db, admin)).immich).toMatchObject({
      errorCode: "immich_unreachable",
    });

    // Failing on an album's photos, after the album list: still nothing changes.
    immich.state.fail = { path: "/search", status: 502 };
    expect(await sync()).toMatchObject({ outcome: "failed" });
    server = await db.immichServer.findFirstOrThrow();
    expect(server.failures).toBe(2);
    expect(toInstant(server.nextSyncAt).equals(now.add({ minutes: 30 }))).toBe(true);
    expect(await db.photo.count({ where: { source: "immich", deletedAt: null } })).toBe(live);

    immich.state.fail = null;
    expect(await sync()).toMatchObject({ outcome: "synced", left: 1 });
    server = await db.immichServer.findFirstOrThrow();
    expect(server).toMatchObject({ failures: 0, errorCode: null });
  });

  // Only a successful album list can unchoose an album: an album Immich lists but can't find leaves things as they are.
  it("PHO-1: an album Immich lists but can't read keeps its photos", async () => {
    const held = await db.albumPhoto.count({ where: { albumId: beach } });
    immich.state.fail = {
      path: "/search/metadata",
      status: 400,
      message: "Not found or no album.read access",
    };
    expect(await sync()).toMatchObject({ outcome: "synced", left: 0 });
    expect(await db.albumPhoto.count({ where: { albumId: beach } })).toBe(held);
    immich.state.fail = null;
  });

  it("PHO-1: an album Immich's album list lacks is unchosen, and its photos leave", async () => {
    // Its photos in no other album: those leave.
    const only = await db.photo.count({
      where: {
        source: "immich",
        deletedAt: null,
        albums: { some: { albumId: beach }, none: { albumId: camping } },
      },
    });
    expect(only).toBeGreaterThan(0);
    immich.state.albums = [{ id: CAMPING, name: "Camping trip" }];
    immich.state.assets = immich.state.assets.map((asset) => ({
      ...asset,
      albumIds: asset.albumIds.filter((id) => id !== BEACH),
    }));
    expect(await sync()).toMatchObject({ outcome: "synced", left: only });
    expect((await db.album.findUniqueOrThrow({ where: { id: beach } })).deletedAt).not.toBeNull();
    // Photos in Camping too stay; the unchosen album's links go with it, unseen, as an admin's unchoosing leaves them.
    expect(
      await db.photo.count({
        where: {
          source: "immich",
          deletedAt: null,
          albums: { some: { albumId: beach }, none: { albumId: camping } },
        },
      }),
    ).toBe(0);
    // Chosen again, for the tests below.
    immich.state.albums.push({ id: BEACH, name: "Beach" });
    await db.album.update({ where: { id: beach }, data: { deletedAt: null } });
  });
});

describe("syncDueImmich", () => {
  it("PHO-1: runs only when due, and a run past its budget leaves the rest to the next minute", async () => {
    now = now.add({ minutes: 1 });
    const options = { fetch: immich.fetch, secret: SECRET, heicThread, budgetMs: 0 };
    expect(await syncDueImmich(db, { ...options, now })).toBeNull();
    put(
      { id: "one", albumIds: [BEACH], original: fixture("png-plain.png") },
      { id: "two", albumIds: [BEACH], original: fixture("webp-plain.webp") },
    );
    // Linking an album makes the sync due at once.
    await db.immichServer.updateMany({ data: { nextSyncAt: fromInstant(now) } });
    expect(await syncDueImmich(db, { ...options, now })).toMatchObject({ added: 1, remaining: 1 });
    expect(toInstant((await db.immichServer.findFirstOrThrow()).nextSyncAt).equals(now)).toBe(true);
    now = now.add({ minutes: 1 });
    expect(await syncDueImmich(db, { ...options, now })).toMatchObject({ added: 1, remaining: 0 });
    expect(await syncDueImmich(db, { ...options, now: now.add({ minutes: 1 }) })).toBeNull();
    expect((await photoOf("two"))?.albumIds).toEqual([beach]);
  });

  // The bug this guards against (#688): Sync now or a newly chosen album, mid-run, made the sync due, and the next
  // minute started a second run beside the first, downloading the same new photos twice.
  it("PHO-1: starts no second sync while one is under way, and runs the one asked for once it ends", async () => {
    now = now.add({ minutes: 20 });
    const options = { fetch: immich.fetch, secret: SECRET, heicThread };
    // A sync started a minute ago is under way, and Sync now has made the next one due.
    await db.immichServer.updateMany({
      data: {
        syncStartedAt: fromInstant(now.subtract({ minutes: 1 })),
        nextSyncAt: fromInstant(now),
      },
    });
    expect(await syncDueImmich(db, { ...options, now })).toBeNull();
    // That sync ends: it keeps the time asked for, so the next minute syncs again, and no sync is under way.
    await syncImmich(db, { ...options, now });
    const ended = await db.immichServer.findFirstOrThrow();
    expect(toInstant(ended.nextSyncAt).equals(now)).toBe(true);
    expect(ended.syncStartedAt).toBeNull();
    expect(await syncDueImmich(db, { ...options, now })).not.toBeNull();
    // A sync left under way past its claim (its worker died) no longer keeps the next one off.
    const later = now.add({ minutes: 30 });
    await db.immichServer.updateMany({
      data: {
        syncStartedAt: fromInstant(later.subtract({ minutes: 11 })),
        nextSyncAt: fromInstant(later),
      },
    });
    expect(await syncDueImmich(db, { ...options, now: later })).not.toBeNull();
    // A run nobody asked about sets the next sync 15 minutes on, as before.
    expect(
      toInstant((await db.immichServer.findFirstOrThrow()).nextSyncAt).equals(
        later.add({ minutes: 15 }),
      ),
    ).toBe(true);
    now = later;
  });
});

describe("changes in Immich", () => {
  /** A file whose first bytes say JPEG but whose rest can't be read. */
  const broken = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: 64 }, () => 7)]);

  it("PHO-1: a caption, a date, and a chosen album's name follow Immich", async () => {
    put({
      id: "follow",
      albumIds: [CAMPING],
      original: fixture("png-plain.png"),
      mimeType: "image/png",
      description: "Old words",
      fileCreatedAt: "2031-01-01T10:00:00.000Z",
    });
    await sync();
    const camp = immich.state.albums.find((album) => album.id === CAMPING);
    if (camp !== undefined) camp.name = "Camping 2031";
    put({
      id: "follow",
      albumIds: [CAMPING],
      original: fixture("png-plain.png"),
      mimeType: "image/png",
      description: "New words",
      fileCreatedAt: "2031-01-02T10:00:00.000Z",
    });
    await sync();
    const photo = await photoOf("follow");
    expect(photo?.caption).toBe("New words");
    expect(instantOf(photo?.takenAt ?? null)?.toString()).toBe("2031-01-02T10:00:00Z");
    expect(instantOf(photo?.sortedAt ?? null)?.toString()).toBe("2031-01-02T10:00:00Z");
    expect((await db.album.findUniqueOrThrow({ where: { id: camping } })).name).toBe(
      "Camping 2031",
    );
  });

  // The bug this guards against (#1359): a cut through an emoji's surrogate pair was stored with a replacement
  // character, never matched Immich's again, and rewrote the photo with a notice at every sync.
  it("PHO-1: a caption too long is cut by character, and the next sync leaves it as it is", async () => {
    put({
      id: "wordy",
      albumIds: [CAMPING],
      original: fixture("png-plain.png"),
      mimeType: "image/png",
      description: `${"a".repeat(499)}\u{1F332} and more`,
    });
    await sync();
    const first = await photoOf("wordy");
    expect(first?.caption).toBe(`${"a".repeat(499)}\u{1F332}`);
    await sync();
    expect((await photoOf("wordy"))?.updatedAt).toEqual(first?.updatedAt);
  });

  // Browsers and the service worker keep a media key's files for good, so a replaced file needs a new id.
  it("PHO-2, PHO-4: a file replaced in Immich comes again under a new id and the old row leaves, unless hidden", async () => {
    put({
      id: "swap",
      albumIds: [CAMPING],
      original: fixture("png-plain.png"),
      mimeType: "image/png",
    });
    await sync();
    const before = await photoOf("swap");
    put({
      id: "swap",
      albumIds: [CAMPING],
      original: fixture("webp-plain.webp"),
      mimeType: "image/webp",
      checksum: "sum-swap-2",
    });
    await sync();
    const after = await photoOf("swap");
    expect(after).toMatchObject({ status: "ready", hidden: false, sourceChecksum: "sum-swap-2" });
    expect(after?.id).not.toBe(before?.id);
    expect(after?.albumIds).toEqual([camping]);
    const old = await db.photo.findUniqueOrThrow({ where: { id: before?.id ?? "" } });
    expect(old.deletedAt).not.toBeNull();

    // A hidden photo is never downloaded again, so a file replaced for it changes nothing (#1209).
    await db.photo.update({ where: { id: after?.id ?? "" }, data: { hidden: true } });
    const requests = imageRequests().length;
    put({
      id: "swap",
      albumIds: [CAMPING],
      original: fixture("png-plain.png"),
      mimeType: "image/png",
      checksum: "sum-swap-3",
    });
    await sync();
    expect(await photoOf("swap")).toMatchObject({
      id: after?.id,
      hidden: true,
      sourceChecksum: "sum-swap-2",
    });
    expect(imageRequests()).toHaveLength(requests);
  });

  it("PHO-2: a photo whose original couldn't be read is tried once more from Immich's preview, and only once", async () => {
    put(
      {
        id: "mend",
        albumIds: [CAMPING],
        original: broken,
        preview: fixture("jpeg-orientation-6.jpg"),
      },
      { id: "lost", albumIds: [CAMPING], original: broken, preview: broken },
    );
    await sync();
    expect(await photoOf("mend")).toMatchObject({ status: "failed", error: "corrupt" });
    await sync();
    expect(await photoOf("mend")).toMatchObject({ status: "ready" });
    expect(await photoOf("lost")).toMatchObject({ status: "failed", error: "preview_failed" });
    const asked = imageRequests().length;
    await sync();
    expect(imageRequests().length).toBe(asked);
  });
});

describe("larger displays", () => {
  // #664: a 2600 × 1950 original is cut to 1920 px at first; a 2560 × 1440 display's report makes it 2560 px.
  it("PHO-2: a photo cut to its size is made again, larger, under a new id once a larger display reports", async () => {
    const original = new Uint8Array(
      await sharp({
        create: { width: 2600, height: 1950, channels: 3, background: { r: 200, g: 120, b: 40 } },
      })
        .jpeg()
        .toBuffer(),
    );
    put(
      { id: "dunes", albumIds: [CAMPING], original, description: "Dunes" },
      {
        id: "pebble",
        albumIds: [CAMPING],
        original: fixture("png-plain.png"),
        mimeType: "image/png",
      },
    );
    await sync();
    const before = await photoOf("dunes");
    expect(before).toMatchObject({ width: 1920, height: 1440, displaySize: 1920 });
    expect(await photoOf("pebble")).toMatchObject({ width: 64, displaySize: 1920 });

    // The display's report brings the next sync forward, which was 15 minutes off.
    const member = await db.member.findFirstOrThrow();
    const device = await db.device.create({
      data: { name: "Hall", pairedAt: new Date(), pairedByMemberId: member.id },
    });
    const display = {
      kind: "device",
      deviceId: device.id,
      permissions: DEFAULT_DISPLAY_PERMISSIONS,
    } as const;
    await db.immichServer.update({
      where: { singleton: true },
      data: { nextSyncAt: fromInstant(nowInstant().add({ minutes: 15 })) },
    });
    await reportScreen(db, display, { width: 2560, height: 1440 });
    const due = await db.immichServer.findUniqueOrThrow({ where: { singleton: true } });
    expect(toInstant(due.nextSyncAt).epochMilliseconds).toBeLessThanOrEqual(
      nowInstant().epochMilliseconds,
    );

    // Only the photo cut to its size is downloaded again: the small one's original is smaller than either size.
    const asked = imageRequests().length;
    expect(await sync()).toMatchObject({ outcome: "synced", enlarged: 1, larger: 0 });
    expect(
      imageRequests()
        .slice(asked)
        .map((request) => request.path),
    ).toEqual(["/assets/dunes/original"]);
    const after = await photoOf("dunes");
    expect(after).toMatchObject({
      width: 2560,
      height: 1920,
      displaySize: 2560,
      caption: "Dunes",
      hidden: false,
      createdAt: before?.createdAt,
      sortedAt: before?.sortedAt,
      albumIds: [camping],
    });
    expect(after?.id).not.toBe(before?.id);
    const old = await db.photo.findUniqueOrThrow({ where: { id: before?.id ?? "" } });
    expect(old.deletedAt).not.toBeNull();
    expect(existsSync(resolvePhotoPath(old.displayKey))).toBe(false);
    expect(existsSync(resolvePhotoPath(after?.displayKey ?? ""))).toBe(true);

    // Nothing more at this size; and a sync backing off isn't brought forward by a still larger screen.
    const settled = imageRequests().length;
    expect(await sync()).toMatchObject({ enlarged: 0, larger: 0 });
    expect(imageRequests().length).toBe(settled);
    const later = fromInstant(nowInstant().add({ minutes: 30 }));
    await db.immichServer.update({
      where: { singleton: true },
      data: { failures: 2, nextSyncAt: later },
    });
    await reportScreen(db, display, { width: 3840, height: 2160 });
    const backingOff = await db.immichServer.findUniqueOrThrow({ where: { singleton: true } });
    expect(backingOff.nextSyncAt).toEqual(later);
    await db.immichServer.update({ where: { singleton: true }, data: { failures: 0 } });
  });
});

describe("files gone from the data directory", () => {
  // #2056: a data directory that lost photos/ left every row saying ready, and nothing downloaded them again, so Home's
  // photos card stayed blank.
  it("PHO-1: a photo whose files are gone comes again as the same photo, and is reported", async () => {
    // The larger screen reported above makes some photos larger first.
    await sync();
    vi.stubEnv("APP_TELEMETRY_URL", "http://reports.local");
    await db.household.updateMany({ data: { reportsAnsweredAt: new Date() } });
    const follow = await photoOf("follow");
    const pebble = await photoOf("pebble");
    const hidden = await photoOf("swap");
    // One photo's whole directory, another's thumbnail alone, and a hidden one's, which is never fetched.
    rmSync(dirname(resolvePhotoPath(follow?.displayKey ?? "")), { recursive: true });
    rmSync(resolvePhotoPath(pebble?.thumbKey ?? ""));
    rmSync(dirname(resolvePhotoPath(hidden?.displayKey ?? "")), { recursive: true });
    const asked = imageRequests().length;
    expect(await sync()).toMatchObject({ outcome: "synced", added: 2, left: 0, remaining: 0 });
    expect(
      imageRequests()
        .slice(asked)
        .map((request) => request.path)
        .sort(),
    ).toEqual(["/assets/follow/original", "/assets/pebble/original"]);
    expect(await photoOf("follow")).toMatchObject({
      id: follow?.id,
      status: "ready",
      caption: "New words",
      albumIds: [camping],
    });
    expect(await photoOf("pebble")).toMatchObject({ id: pebble?.id, status: "ready" });
    for (const key of [follow?.displayKey, follow?.thumbKey, pebble?.thumbKey]) {
      expect(existsSync(resolvePhotoPath(key ?? ""))).toBe(true);
    }
    expect(await db.reportOutbox.findMany()).toMatchObject([
      { kind: "error", body: { report: { name: "MissingPhotoFiles", where: "sync-immich" } } },
    ]);
    vi.unstubAllEnvs();

    // With the files back, nothing more is fetched.
    const settled = imageRequests().length;
    expect(await sync()).toMatchObject({ added: 0 });
    expect(imageRequests()).toHaveLength(settled);
  });
});

describe("unlinkImmichAlbum", () => {
  /** The flowers in the Garden album alone, by asset id. */
  const flowers = ["rose", "tulip", "fern"];
  /** Their rows, as first synced. */
  const rows = new Map<string, string>();
  let garden = "";

  // The bug this guards against (#1359): unchoosing only deleted the album, and its photos stayed in the library, on
  // Home and in the screensaver, until a sync succeeded, which never came while Immich was down.
  it("PHO-1: takes out the album's photos no other album holds at once, while Immich is unreachable", async () => {
    immich.state.albums.push({ id: GARDEN, name: "Garden" });
    put(...flowers.map((id) => ({ id, albumIds: [GARDEN], original: fixture("png-plain.png") })), {
      id: "ivy",
      albumIds: [GARDEN, BEACH],
      original: fixture("webp-plain.webp"),
    });
    const deps = { fetch: immich.fetch, secret: SECRET };
    garden = (await linkImmichAlbum(db, admin, GARDEN, deps)).albumId ?? "";
    expect(await sync()).toMatchObject({ outcome: "synced", added: 4 });
    for (const id of flowers) rows.set(id, (await photoOf(id))?.id ?? "");

    immich.state.fail = { path: "/", status: 503 };
    await unlinkImmichAlbum(db, admin, GARDEN);
    for (const id of rows.values()) {
      const row = await db.photo.findUniqueOrThrow({ where: { id } });
      expect(row.deletedAt).not.toBeNull();
      expect(existsSync(resolvePhotoPath(row.displayKey))).toBe(false);
    }
    // In the Beach album too: it stays.
    expect(await photoOf("ivy")).toMatchObject({ status: "ready", deletedAt: null });
    const shown = (await listPhotos(db, admin, { limit: 200 })).photos.map((photo) => photo.id);
    for (const id of rows.values()) expect(shown).not.toContain(id);
    const audit = await db.auditLog.findFirstOrThrow({
      where: { action: "immich.unlink", entityId: garden },
    });
    expect(audit.diff).toMatchObject({ immichAlbumId: GARDEN, photos: 3 });
    // The sync can't reach Immich, and brings nothing back.
    expect(await sync()).toMatchObject({ outcome: "failed", left: 0 });
    expect(await photoOf("rose")).toBeNull();
    immich.state.fail = null;
  });

  // The bug this guards against (#1359): restored rows were marked as photos Immich couldn't send, which never count
  // as remaining, so a run out of time left the rest of a large album to syncs 15 minutes apart.
  it("PHO-1: an album chosen again has every photo queued for the next run, as the same photos", async () => {
    await linkImmichAlbum(db, admin, GARDEN, { fetch: immich.fetch, secret: SECRET });
    expect(await sync({ budgetMs: 0 })).toMatchObject({
      outcome: "synced",
      added: 1,
      remaining: 2,
    });
    expect(toInstant((await db.immichServer.findFirstOrThrow()).nextSyncAt).equals(now)).toBe(true);
    expect(await sync({ budgetMs: 0 })).toMatchObject({ added: 1, remaining: 1 });
    expect(await sync()).toMatchObject({ added: 1, remaining: 0 });
    for (const [assetId, id] of rows) {
      expect(await photoOf(assetId)).toMatchObject({ id, status: "ready", albumIds: [garden] });
    }
    expect(
      toInstant((await db.immichServer.findFirstOrThrow()).nextSyncAt).equals(
        now.add({ minutes: 15 }),
      ),
    ).toBe(true);
  });
});

describe("disconnectImmich", () => {
  it("PHO-1: takes every Immich photo out with the albums, and the sync then finds nothing to do", async () => {
    expect(await db.photo.count({ where: { source: "immich", deletedAt: null } })).toBeGreaterThan(
      0,
    );
    await disconnectImmich(db, admin);
    expect(await db.photo.count({ where: { source: "immich", deletedAt: null } })).toBe(0);
    expect(await sync()).toEqual({
      outcome: "missing",
      added: 0,
      left: 0,
      remaining: 0,
      enlarged: 0,
      larger: 0,
    });
  });
});
