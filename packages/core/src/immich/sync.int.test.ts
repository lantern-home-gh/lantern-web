// sync.int.test.ts: the Immich sync against the fake Immich, a real database, and a real data directory: photos arrive
// once with nothing stored, follow their albums and their files, leave, and come back, and a failing server backs off.

// Every test builds on the last, as one household's Immich would change over a few days.

import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { mediaKey, nowInstant, type Temporal } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "../db";
import { fromInstant, toInstant } from "../db/dates";
import { resolvePhotoPath, writePhotoFiles } from "../files/photos";
import { fakeImmich, type FakeAsset } from "../integrations/immich/test-support";
import { getIntegrationsStatus } from "../integrations/status";
import { listPhotos } from "../photos/library";
import type { Principal } from "../principal";
import { linkImmichAlbum, unlinkImmichAlbum } from "./albums";
import { connectImmich, disconnectImmich } from "./connection";
import { syncDueImmich, syncImmich } from "./sync";

const db = getDb();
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
 * Syncs, a minute after the last sync.
 *
 * @returns What the sync did.
 */
function sync() {
  now = now.add({ minutes: 1 });
  return syncImmich(db, { fetch: immich.fetch, secret: SECRET, now });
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
 * Makes a synced photo one that was downloaded before the sync kept only the list: its files here, at the size they
 * were made, and no hash of Immich's preview.
 *
 * @param assetId - The asset.
 * @returns Its row.
 */
async function storedHere(assetId: string) {
  const { id } = await db.photo.findFirstOrThrow({
    where: { sourceRef: assetId, deletedAt: null },
  });
  await writePhotoFiles(id, [
    { key: mediaKey(id, "display", "webp"), bytes: Uint8Array.from([1, 2, 3]) },
    { key: mediaKey(id, "thumb", "webp"), bytes: Uint8Array.from([4]) },
  ]);
  return db.photo.update({
    where: { id },
    data: {
      storage: "local",
      width: 1920,
      height: 1440,
      displaySize: 1920,
      bytes: 4,
      sourceThumbhash: null,
    },
  });
}

/**
 * Whether a photo has files in the data directory.
 *
 * @param photo - Its row, or its asset's live one.
 * @returns True for any file.
 */
const isStored = (photo: { displayKey: string } | null) =>
  existsSync(dirname(resolvePhotoPath(photo?.displayKey ?? "")));

/**
 * The minutes from the last sync to the next.
 *
 * @returns They, as a fraction.
 */
async function minutesToNext(): Promise<number> {
  const { nextSyncAt } = await db.immichServer.findFirstOrThrow();
  return (toInstant(nextSyncAt).epochMilliseconds - now.epochMilliseconds) / 60_000;
}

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
  it("PHO-1: an album's photos arrive once, with Immich's caption, date, and size, and nothing stored", async () => {
    put(
      {
        id: "jpeg",
        albumIds: [CAMPING],
        description: " Tent up ",
        fileCreatedAt: "2031-02-14T09:30:00.000Z",
        // On its side: seen upright, it's 3000 by 4000.
        width: 4000,
        height: 3000,
        orientation: "6",
      },
      { id: "heic", albumIds: [CAMPING] },
      { id: "png", albumIds: [CAMPING] },
      { id: "webp", albumIds: [CAMPING] },
      { id: "shell", albumIds: [BEACH] },
    );
    immich.state.requests.length = 0;
    expect(await sync()).toEqual({ outcome: "synced", added: 5, left: 0 });
    // Of the photos themselves, the sync asks for one thumbnail, to check the key.
    const pictures = immich.state.requests.filter(({ path }) => path.startsWith("/assets/"));
    expect(pictures.map(({ path }) => path.split("?")[1])).toEqual(["size=thumbnail"]);
    const jpeg = await photoOf("jpeg");
    expect(jpeg).toMatchObject({
      status: "ready",
      storage: "immich",
      caption: "Tent up",
      albumIds: [camping],
      hidden: false,
      sourceChecksum: "sum-jpeg",
      width: 3000,
      height: 4000,
      bytes: null,
    });
    expect(jpeg?.takenAt?.toISOString()).toBe("2031-02-14T09:30:00.000Z");
    expect(jpeg?.sortedAt.toISOString()).toBe("2031-02-14T09:30:00.000Z");
    expect(isStored(jpeg)).toBe(false);
    const server = await db.immichServer.findFirstOrThrow();
    expect(instantOf(server.lastSyncedAt)?.equals(now)).toBe(true);
    expect(await minutesToNext()).toBe(15);

    // A second sync changes nothing.
    const rows = await db.photo.findMany({ orderBy: { id: "asc" } });
    expect(await sync()).toEqual({ outcome: "synced", added: 0, left: 0 });
    expect(await db.photo.findMany({ orderBy: { id: "asc" } })).toEqual(rows);
  });

  it("PHO-1: a photo waits until Immich has made its preview, looked for within a minute while it's new", async () => {
    put({ id: "fresh", albumIds: [CAMPING], hasPreview: false, updatedAt: now.toString() });
    expect(await sync()).toMatchObject({ outcome: "synced", added: 0 });
    expect(await photoOf("fresh")).toBeNull();
    expect(await minutesToNext()).toBeLessThanOrEqual(1);
    put({ id: "fresh", albumIds: [CAMPING], updatedAt: now.toString() });
    expect(await sync()).toMatchObject({ added: 1 });
    expect(await photoOf("fresh")).toMatchObject({ status: "ready" });
    expect(await minutesToNext()).toBe(15);

    // A file Immich can't read never gets one, and mustn't keep the sync coming back.
    const old = now.subtract({ hours: 2 }).toString();
    put({ id: "unreadable", albumIds: [CAMPING], hasPreview: false, updatedAt: old });
    expect(await sync()).toMatchObject({ added: 0 });
    expect(await minutesToNext()).toBe(15);
    // One it can't make again doesn't take away a photo that shows.
    put({ id: "fresh", albumIds: [CAMPING], hasPreview: false, updatedAt: old });
    expect(await sync()).toMatchObject({ added: 0, left: 0 });
    expect(await photoOf("fresh")).toMatchObject({ status: "ready" });
  });

  // The album is larger than a statement takes, so its photos are written in pieces.
  it("PHO-1: a large album arrives in one sync, and follows Immich in one", async () => {
    const ids = Array.from({ length: 1_100 }, (_, index) => `many-${String(index)}`);
    put(...ids.map((id) => ({ id, albumIds: [BEACH] })));
    expect(await sync()).toMatchObject({ added: 1_100 });
    put(...ids.map((id) => ({ id, albumIds: [BEACH], description: `It's "${id}" \\ ✓` })));
    await sync();
    expect((await photoOf("many-0"))?.caption).toBe('It\'s "many-0" \\ ✓');
    expect((await photoOf("many-1099"))?.caption).toBe('It\'s "many-1099" \\ ✓');
    immich.state.assets = immich.state.assets.filter((asset) => !ids.includes(asset.id));
    expect(await sync()).toMatchObject({ left: 1_100 });
    await db.photo.deleteMany({ where: { sourceRef: { in: ids } } });
  });

  it("PHO-1: a photo in two albums is one photo in both, and leaves only once it is in neither", async () => {
    put({ id: "png", albumIds: [CAMPING, BEACH] });
    const { id } = await storedHere("png");
    expect(await sync()).toMatchObject({ added: 0, left: 0 });
    expect(await photoOf("png")).toMatchObject({ id, albumIds: [camping, beach].sort() });

    put({ id: "png", albumIds: [BEACH] });
    expect(await sync()).toMatchObject({ added: 0, left: 0 });
    expect(await photoOf("png")).toMatchObject({ id, albumIds: [beach] });

    // Removed from its last album, or trashed in Immich: it leaves, and a stored one's files go.
    expect(isStored(await photoOf("png"))).toBe(true);
    put({ id: "png", albumIds: [] }, { id: "webp", albumIds: [CAMPING], isTrashed: true });
    expect(await sync()).toMatchObject({ added: 0, left: 2 });
    expect(await photoOf("png")).toBeNull();
    expect(await photoOf("webp")).toBeNull();
    const gone = await db.photo.findFirstOrThrow({ where: { id } });
    expect(gone.deletedAt).not.toBeNull();
    expect(isStored(gone)).toBe(false);
    expect(await db.albumPhoto.count({ where: { photoId: id } })).toBe(0);
  });

  // PHO-4: a hide is Lantern's own, and lasts however often the photo leaves and comes back (#1209).
  it("PHO-1, PHO-4: a photo back in a chosen album is the same photo, shown from Immich, or still hidden", async () => {
    const id = (await photoOf("jpeg"))?.id ?? "";
    await db.photo.update({ where: { id }, data: { hidden: true } });
    const stored = await storedHere("heic");
    // Taken out of their album in Immich, then put back.
    inAlbums("jpeg");
    inAlbums("heic");
    expect(await sync()).toMatchObject({ left: 2 });
    expect(await photoOf("jpeg")).toBeNull();
    expect(isStored(stored)).toBe(false);
    inAlbums("jpeg", CAMPING);
    inAlbums("heic", CAMPING);
    expect(await sync()).toMatchObject({ added: 1, left: 0 });
    expect(await photoOf("jpeg")).toMatchObject({ id, hidden: true, albumIds: [camping] });
    // Its files went when it left, so it's Immich's to show now.
    expect(await photoOf("heic")).toMatchObject({
      id: stored.id,
      status: "ready",
      storage: "immich",
      bytes: null,
      displaySize: null,
      albumIds: [camping],
    });

    // However long ago it left, while its row is kept, the same row comes back.
    const png = await db.photo.findFirstOrThrow({ where: { sourceRef: "png" } });
    const old = now.subtract({ hours: 40 * 24 });
    await db.photo.update({ where: { id: png.id }, data: { deletedAt: fromInstant(old) } });
    put({ id: "png", albumIds: [CAMPING] });
    expect(await sync()).toMatchObject({ added: 1 });
    expect((await photoOf("png"))?.id).toBe(png.id);
  });

  // A key like this lists everything, so without the check Settings would say all is well while no picture showed.
  it("PHO-1: a key that may no longer show pictures fails the sync, which changes nothing", async () => {
    const library = () =>
      Promise.all([
        db.photo.findMany({ orderBy: { id: "asc" } }),
        db.album.findMany({ orderBy: { id: "asc" } }),
        db.albumPhoto.count(),
      ]);
    const before = await library();
    const { albums, assets } = immich.state;
    // A photo added, one taken out, an album renamed, and another gone.
    immich.state.albums = [{ id: CAMPING, name: "Renamed" }];
    put({ id: "added", albumIds: [CAMPING] }, { id: "heic", albumIds: [] });
    immich.state.lacks = ["asset.view"];
    expect(await sync()).toEqual({ outcome: "failed", added: 0, left: 0 });
    expect(await library()).toEqual(before);
    expect(await db.immichServer.findFirstOrThrow()).toMatchObject({
      failures: 1,
      errorCode: "immich_unauthorized",
    });
    Object.assign(immich.state, { albums, assets, lacks: [] });
    expect(await sync()).toMatchObject({ outcome: "synced", added: 0, left: 0 });
  });

  it("PHO-1: one photo Immich has lost the file of doesn't fail the sync", async () => {
    immich.state.fail = { path: "/assets/heic/", status: 500 };
    immich.state.requests.length = 0;
    // The check starts at a photo picked by chance: from every place in the library, the lost one comes first once.
    const chance = vi.spyOn(Math, "random");
    for (let tenth = 0; tenth < 10; tenth += 1) {
      chance.mockReturnValueOnce(tenth / 10);
      expect(await sync()).toMatchObject({ outcome: "synced" });
    }
    chance.mockRestore();
    const asked = immich.state.requests.map(({ path }) => path.split("/")[2] ?? "");
    expect(asked).toContain("heic");
    immich.state.fail = null;
  });

  it("PHO-1, OPS-3: an unreachable server backs off and shows its error, and removes nothing", async () => {
    const live = await db.photo.count({ where: { source: "immich", deletedAt: null } });
    put({ id: "heic", albumIds: [] });
    immich.state.fail = { path: "/albums", status: 503 };
    expect(await sync()).toEqual({ outcome: "failed", added: 0, left: 0 });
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
  it("PHO-1: runs only when due", async () => {
    now = now.add({ minutes: 1 });
    const options = { fetch: immich.fetch, secret: SECRET };
    expect(await syncDueImmich(db, { ...options, now })).toBeNull();
    put({ id: "one", albumIds: [BEACH] });
    // Linking an album makes the sync due at once.
    await db.immichServer.updateMany({ data: { nextSyncAt: fromInstant(now) } });
    expect(await syncDueImmich(db, { ...options, now })).toMatchObject({ added: 1 });
    expect(await syncDueImmich(db, { ...options, now: now.add({ minutes: 1 }) })).toBeNull();
    expect((await photoOf("one"))?.albumIds).toEqual([beach]);
  });

  // The bug this guards against (#688): Sync now or a newly chosen album, mid-run, made the sync due, and the next
  // minute started a second run beside the first, adding the same new photos twice.
  it("PHO-1: starts no second sync while one is under way, and runs the one asked for once it ends", async () => {
    now = now.add({ minutes: 20 });
    const options = { fetch: immich.fetch, secret: SECRET };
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
  it("PHO-1: a caption, a date, and a chosen album's name follow Immich", async () => {
    put({
      id: "follow",
      albumIds: [CAMPING],
      description: "Old words",
      fileCreatedAt: "2031-01-01T10:00:00.000Z",
    });
    await sync();
    const camp = immich.state.albums.find((album) => album.id === CAMPING);
    if (camp !== undefined) camp.name = "Camping 2031";
    put({
      id: "follow",
      albumIds: [CAMPING],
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
      description: `${"a".repeat(499)}\u{1F332} and more`,
    });
    await sync();
    const first = await photoOf("wordy");
    expect(first?.caption).toBe(`${"a".repeat(499)}\u{1F332}`);
    await sync();
    expect((await photoOf("wordy"))?.updatedAt).toEqual(first?.updatedAt);
  });

  // Devices keep a picture under its address for good, so a replaced file needs a new id. Immich changes the checksum at
  // once and the preview later: shown in between, the old picture would be kept under the new address.
  it("PHO-2: a file replaced in Immich comes under a new id, once Immich has made its new preview", async () => {
    const swap = { id: "swap", albumIds: [CAMPING] };
    put({ ...swap, thumbhash: "first" });
    await sync();
    const before = await photoOf("swap");
    const second = { ...swap, checksum: "sum-swap-2", description: "Again" };
    put({ ...second, thumbhash: "first", updatedAt: now.toString() });
    expect(await sync()).toMatchObject({ added: 0, left: 0 });
    // The old one goes on showing, with what Immich says of it now.
    expect(await photoOf("swap")).toMatchObject({
      id: before?.id,
      caption: "Again",
      sourceChecksum: "sum-swap",
    });
    expect(await minutesToNext()).toBeLessThanOrEqual(1);

    put({ ...second, thumbhash: "second", updatedAt: now.toString() });
    expect(await sync()).toMatchObject({ added: 0, left: 0 });
    const after = await photoOf("swap");
    expect(after).toMatchObject({
      status: "ready",
      storage: "immich",
      sourceChecksum: "sum-swap-2",
      sourceThumbhash: "second",
      albumIds: [camping],
    });
    expect(after?.id).not.toBe(before?.id);
    const old = await db.photo.findUniqueOrThrow({ where: { id: before?.id ?? "" } });
    expect(old.deletedAt).not.toBeNull();

    // A new file that looks the same has the same hash, so a day later it's taken to be there.
    const third = { ...swap, checksum: "sum-swap-3", thumbhash: "second" };
    put({ ...third, updatedAt: now.subtract({ hours: 23 }).toString() });
    await sync();
    expect((await photoOf("swap"))?.id).toBe(after?.id);
    now = now.add({ hours: 1 });
    await sync();
    expect(await photoOf("swap")).toMatchObject({ sourceChecksum: "sum-swap-3" });
    expect((await photoOf("swap"))?.id).not.toBe(after?.id);
  });

  it("PHO-4: a file replaced for a hidden photo changes nothing, even as it's being hidden", async () => {
    const id = (await photoOf("swap"))?.id ?? "";
    put({ id: "swap", albumIds: [CAMPING], checksum: "sum-swap-4", thumbhash: "fourth" });
    // Hidden by someone after the sync has read the photo and before it replaces it.
    let syncing: ReturnType<typeof sync> | undefined;
    await db.$transaction(
      async (tx) => {
        await tx.photo.update({ where: { id }, data: { hidden: true } });
        syncing = sync();
        await expect
          .poll(async () => {
            const [row] = await db.$queryRaw<{ waiting: bigint }[]>`
              SELECT count(*) AS waiting FROM pg_locks
              JOIN pg_stat_activity USING (pid) WHERE datname = current_database() AND NOT granted`;
            return Number(row?.waiting);
          })
          .toBeGreaterThan(0);
      },
      { timeout: 15_000 },
    );
    expect(await syncing).toMatchObject({ outcome: "synced", added: 0, left: 0 });
    await sync();
    expect(
      await db.photo.findMany({ where: { sourceRef: "swap", deletedAt: null } }),
    ).toMatchObject([{ id, hidden: true, sourceChecksum: "sum-swap-3" }]);

    // It leaves and comes back hidden, even if the clock was set back since the rows it replaced left.
    inAlbums("swap");
    await sync();
    const earlier = fromInstant(now.subtract({ hours: 24 * 7 }));
    await db.photo.update({ where: { id }, data: { deletedAt: earlier } });
    inAlbums("swap", CAMPING);
    await sync();
    expect(
      await db.photo.findMany({ where: { sourceRef: "swap", deletedAt: null } }),
    ).toMatchObject([{ id, hidden: true }]);
  });
});

describe("photos from before nothing was downloaded", () => {
  it("PHO-1: are shown from Immich once a sync finds them there, and keep their files until they leave", async () => {
    const stored = await storedHere("follow");
    // One from before checksums were kept.
    await db.photo.update({ where: { id: stored.id }, data: { sourceChecksum: null } });
    const listed = { id: "follow", albumIds: [CAMPING], width: 4000, height: 3000 };
    // Immich has no preview of it now, so the one here is still needed.
    put({ ...listed, description: "Words", hasPreview: false });
    expect(await sync()).toMatchObject({ added: 0, left: 0 });
    expect(await photoOf("follow")).toMatchObject({
      id: stored.id,
      storage: "local",
      caption: "Words",
      width: 1920,
      height: 1440,
      bytes: 4,
    });
    put({ ...listed, description: "Words" });
    expect(await sync()).toMatchObject({ added: 0, left: 0 });
    expect(await photoOf("follow")).toMatchObject({
      id: stored.id,
      storage: "immich",
      caption: "Words",
      width: 4000,
      height: 3000,
      displaySize: 1920,
      bytes: 4,
      sourceChecksum: "sum-follow",
      sourceThumbhash: expect.any(String) as string,
    });
    expect(isStored(stored)).toBe(true);

    // Replaced in Immich, it's Immich's to show, and the old file's copy goes.
    put({ id: "follow", albumIds: [CAMPING], checksum: "sum-follow-2", thumbhash: "another" });
    await sync();
    const after = await photoOf("follow");
    expect(after).toMatchObject({ storage: "immich", sourceChecksum: "sum-follow-2" });
    expect(after?.id).not.toBe(stored.id);
    expect(isStored(stored)).toBe(false);
  });

  it("PHO-1: show from Immich when they had failed to download", async () => {
    const { id } = (await photoOf("wordy")) ?? { id: "" };
    await db.photo.update({
      where: { id },
      data: { storage: "local", status: "failed", error: "corrupt", width: null, height: null },
    });
    const wordy = { id: "wordy", albumIds: [CAMPING], width: 64, height: 48 };
    put({ ...wordy, hasPreview: false });
    expect(await sync()).toMatchObject({ added: 0 });
    expect(await photoOf("wordy")).toMatchObject({ id, status: "failed" });
    put(wordy);
    expect(await sync()).toMatchObject({ added: 1 });
    expect(await photoOf("wordy")).toMatchObject({
      id,
      status: "ready",
      storage: "immich",
      error: null,
      width: 64,
    });
  });

  // The version before made a replaced file's row at once and downloaded it after. One it left waiting has no checksum,
  // and Immich may still have the old file's preview, which a device would keep under the new address for a year.
  it("PHO-2: wait for the new preview when they were made for a replaced file and never downloaded", async () => {
    const { id } = (await photoOf("wordy")) ?? { id: "" };
    const waiting = { storage: "local", status: "failed", error: "waiting" } as const;
    await db.photo.update({
      where: { id },
      data: { ...waiting, sourceChecksum: null, sourceThumbhash: null },
    });
    put({ id: "wordy", albumIds: [CAMPING], checksum: "sum-wordy-2", updatedAt: now.toString() });
    expect(await sync()).toMatchObject({ added: 0, left: 0 });
    expect(await photoOf("wordy")).toMatchObject({ id, ...waiting });
    expect(await minutesToNext()).toBeLessThanOrEqual(1);
    now = now.add({ hours: 24 });
    expect(await sync()).toMatchObject({ added: 1 });
    expect(await photoOf("wordy")).toMatchObject({
      id,
      status: "ready",
      storage: "immich",
      sourceChecksum: "sum-wordy-2",
    });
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
    put(...flowers.map((id) => ({ id, albumIds: [GARDEN] })), {
      id: "ivy",
      albumIds: [GARDEN, BEACH],
    });
    const deps = { fetch: immich.fetch, secret: SECRET };
    garden = (await linkImmichAlbum(db, admin, GARDEN, deps)).albumId ?? "";
    expect(await sync()).toMatchObject({ outcome: "synced", added: 4 });
    for (const id of flowers) rows.set(id, (await photoOf(id))?.id ?? "");
    await storedHere("rose");

    immich.state.fail = { path: "/", status: 503 };
    await unlinkImmichAlbum(db, admin, GARDEN);
    for (const id of rows.values()) {
      const row = await db.photo.findUniqueOrThrow({ where: { id } });
      expect(row.deletedAt).not.toBeNull();
      expect(isStored(row)).toBe(false);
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

  it("PHO-1: an album chosen again has every photo back at the next sync, as the same photos", async () => {
    await linkImmichAlbum(db, admin, GARDEN, { fetch: immich.fetch, secret: SECRET });
    expect(await sync()).toMatchObject({ outcome: "synced", added: 3 });
    for (const [assetId, id] of rows) {
      expect(await photoOf(assetId)).toMatchObject({
        id,
        status: "ready",
        storage: "immich",
        albumIds: [garden],
      });
    }
  });
});

describe("disconnectImmich", () => {
  it("PHO-1: takes every Immich photo out with the albums, and the sync then finds nothing to do", async () => {
    expect(await db.photo.count({ where: { source: "immich", deletedAt: null } })).toBeGreaterThan(
      0,
    );
    const stored = await storedHere("rose");
    await disconnectImmich(db, admin);
    expect(isStored(stored)).toBe(false);
    expect(await db.photo.count({ where: { source: "immich", deletedAt: null } })).toBe(0);
    expect(await sync()).toEqual({ outcome: "missing", added: 0, left: 0 });
  });
});
