// clips.int.test.ts: short videos from Immich against the fake and a real database: off by default, then clips up to 30
// seconds in the library, longer ones counted, and all of them gone once turned off.

// Every test builds on the last, as one household's Immich would change over a few days.

import { existsSync } from "node:fs";
import { mediaKey, nowInstant, type Temporal } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { resolvePhotoPath, writePhotoFiles } from "../files/photos";
import { FAKE_CLIP, fakeImmich, type FakeAsset } from "../integrations/immich/test-support";
import type { Principal } from "../principal";
import { connectImmich, getImmichConnection, setImmichVideos } from "./connection";
import { syncImmich } from "./sync";

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
const KEY = "immich-key";
const ALBUM = "0b6a3c8e-2f0d-4c1a-9a51-6f1e2d3c4b5a";
const immich = fakeImmich({
  apiKey: KEY,
  albums: [{ id: ALBUM, name: "Garden" }],
  assets: [
    { id: "still", albumIds: [ALBUM] },
    // A 3.x length and a 2.x one, both short.
    { id: "short", albumIds: [ALBUM], type: "VIDEO", duration: 12_000 },
    { id: "older", albumIds: [ALBUM], type: "VIDEO", duration: "0:00:08.500000" },
    { id: "long", albumIds: [ALBUM], type: "VIDEO", duration: 45_000 },
    { id: "unmeasured", albumIds: [ALBUM], type: "VIDEO", duration: null },
  ],
});
let admin: Principal = { kind: "anonymous" };
let now: Temporal.Instant = nowInstant();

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
 * The live Immich photo for an asset.
 *
 * @param assetId - The asset.
 * @returns Its row, or null.
 */
const photoOf = (assetId: string) =>
  db.photo.findFirst({ where: { source: "immich", sourceRef: assetId, deletedAt: null } });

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
  await db.album.create({ data: { name: "Garden", immichAlbumId: ALBUM } });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("short videos", () => {
  it("PHO-7: are off at first, so the sync asks Immich for photos alone", async () => {
    expect(await getImmichConnection(db, admin)).toMatchObject({ videos: false, skippedVideos: 0 });
    expect(await sync()).toMatchObject({ outcome: "synced", added: 1 });
    expect(await db.photo.count({ where: { kind: "video" } })).toBe(0);
    const types = immich.state.requests
      .filter((request) => request.path === "/search/metadata")
      .map((request) => (request.body as { filter: { type: { eq: string } } }).filter.type.eq);
    expect(types).toEqual(["IMAGE"]);
    expect(immich.state.requests.some((request) => request.path.includes("/video/"))).toBe(false);
  });

  it("PHO-7: turned on, shows each clip up to 30 seconds from Immich, and counts the longer ones", async () => {
    const connection = await setImmichVideos(db, admin, true);
    expect(connection).toMatchObject({ videos: true, syncing: true });
    expect(await sync()).toMatchObject({ outcome: "synced", added: 2, left: 0 });
    const clip = { kind: "video", status: "ready", storage: "immich" };
    expect(await photoOf("short")).toMatchObject({ ...clip, durationMs: 12_000 });
    expect(await photoOf("older")).toMatchObject({ ...clip, durationMs: 8_500 });
    // Too long, or of no known length: left out, and counted for Settings.
    expect(await photoOf("long")).toBeNull();
    expect(await photoOf("unmeasured")).toBeNull();
    expect(await getImmichConnection(db, admin)).toMatchObject({ videos: true, skippedVideos: 2 });
  });

  // Immich plays the file as it was sent until it has encoded it, and nothing says when it has.
  it("PHO-7: a new clip waits ten minutes, for Immich to encode it", async () => {
    const fresh: FakeAsset = {
      id: "fresh",
      albumIds: [ALBUM],
      type: "VIDEO",
      updatedAt: now.toString(),
    };
    immich.state.assets.push(fresh);
    expect(await sync()).toMatchObject({ outcome: "synced", added: 0 });
    expect(await photoOf("fresh")).toBeNull();
    now = now.add({ minutes: 9 });
    expect(await sync()).toMatchObject({ outcome: "synced", added: 1 });
    immich.state.assets.pop();
    expect(await sync()).toMatchObject({ left: 1 });
  });

  it("PHO-7: turned off, the clips leave the library with any files here, and the photos stay", async () => {
    // One from before nothing was downloaded, its clip a file beside its poster's stills.
    const stored = await photoOf("short");
    const key = mediaKey(stored?.id ?? "", "clip", "mp4");
    await writePhotoFiles(stored?.id ?? "", [{ key, bytes: FAKE_CLIP }]);
    await db.photo.update({ where: { id: stored?.id }, data: { storage: "local", bytes: 24 } });
    expect(await sync()).toMatchObject({ added: 0, left: 0 });
    // Immich's to show now, and its file still here.
    expect(await photoOf("short")).toMatchObject({ storage: "immich", bytes: 24 });
    expect(existsSync(resolvePhotoPath(key))).toBe(true);
    expect(await setImmichVideos(db, admin, false)).toMatchObject({
      videos: false,
      skippedVideos: 0,
    });
    expect(await sync()).toMatchObject({ outcome: "synced", added: 0, left: 2 });
    expect(await photoOf("short")).toBeNull();
    expect(await photoOf("older")).toBeNull();
    expect(existsSync(resolvePhotoPath(key))).toBe(false);
    expect(await photoOf("still")).toMatchObject({ kind: "image", status: "ready" });
  });

  it("PHO-7: only an admin turns them on or off, and only while Immich is connected", async () => {
    const adult: Principal = {
      kind: "user",
      userId: "user-adult",
      memberId: (await db.member.create({ data: { name: "Sam", color: "teal", role: "adult" } }))
        .id,
      role: "adult",
    };
    await expect(setImmichVideos(db, adult, true)).rejects.toMatchObject({
      name: "ForbiddenError",
    });
    await db.immichServer.deleteMany();
    await expect(setImmichVideos(db, admin, true)).rejects.toMatchObject({
      name: "NotFoundError",
    });
  });
});
