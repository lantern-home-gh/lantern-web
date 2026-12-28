// clips.int.test.ts: short videos from Immich against the fake, a real database, and a real data directory: off by
// default, then clips up to 30 seconds kept with a poster, longer ones counted, and all of them gone once turned off.

// Every test builds on the last, as one household's Immich would change over a few days.

import { existsSync, readFileSync, rmSync } from "node:fs";
import { mediaKey, nowInstant, type Temporal } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { resolvePhotoPath } from "../files/photos";
import { FAKE_CLIP, fakeImmich } from "../integrations/immich/test-support";
import type { Principal } from "../principal";
import { connectImmich, getImmichConnection, setImmichVideos } from "./connection";
import { syncImmich } from "./sync";

const db = getDb();
const heicThread = new URL("../images/heic-thread.ts", import.meta.url);
const SECRET = "0123456789abcdef0123456789abcdef";
const KEY = "immich-key";
const ALBUM = "0b6a3c8e-2f0d-4c1a-9a51-6f1e2d3c4b5a";
const poster = new Uint8Array(
  readFileSync(new URL("../images/fixtures/png-plain.png", import.meta.url)),
);

const immich = fakeImmich({
  apiKey: KEY,
  albums: [{ id: ALBUM, name: "Garden" }],
  assets: [
    { id: "still", albumIds: [ALBUM], original: poster, mimeType: "image/png" },
    // A 3.x length and a 2.x one, both short.
    { id: "short", albumIds: [ALBUM], type: "VIDEO", duration: 12_000, preview: poster },
    { id: "older", albumIds: [ALBUM], type: "VIDEO", duration: "0:00:08.500000", preview: poster },
    { id: "long", albumIds: [ALBUM], type: "VIDEO", duration: 45_000, preview: poster },
    { id: "unmeasured", albumIds: [ALBUM], type: "VIDEO", duration: null, preview: poster },
    // Immich's playback answered with something that isn't an MP4.
    {
      id: "garbled",
      albumIds: [ALBUM],
      type: "VIDEO",
      duration: 5_000,
      preview: poster,
      clip: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
    },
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
  return syncImmich(db, { fetch: immich.fetch, secret: SECRET, heicThread, now });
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

  it("PHO-7: turned on, keeps each clip up to 30 seconds with its poster, and counts the longer ones", async () => {
    const connection = await setImmichVideos(db, admin, true);
    expect(connection).toMatchObject({ videos: true, syncing: true });
    expect(await sync()).toMatchObject({ outcome: "synced", added: 2, left: 0 });
    for (const [id, durationMs] of [
      ["short", 12_000],
      ["older", 8_500],
    ] as const) {
      const photo = await photoOf(id);
      expect(photo).toMatchObject({ kind: "video", durationMs, status: "ready" });
      const clip = resolvePhotoPath(mediaKey(photo?.id ?? "", "clip", "mp4"));
      expect([...readFileSync(clip)]).toEqual([...FAKE_CLIP]);
      // The poster's stills are Immich's preview, rendered as any photo's are.
      expect(existsSync(resolvePhotoPath(photo?.displayKey ?? ""))).toBe(true);
      expect(existsSync(resolvePhotoPath(photo?.thumbKey ?? ""))).toBe(true);
      // Settings → Storage counts the clip with the stills.
      expect(photo?.bytes).toBeGreaterThan(FAKE_CLIP.length);
    }
    // Too long, or of no known length: never downloaded, and counted for Settings.
    expect(await photoOf("long")).toBeNull();
    expect(await photoOf("unmeasured")).toBeNull();
    expect(immich.state.requests.some((request) => request.path.startsWith("/assets/long/"))).toBe(
      false,
    );
    expect(await getImmichConnection(db, admin)).toMatchObject({ videos: true, skippedVideos: 2 });
    // A playback that isn't an MP4 fails alone, seen by nobody.
    expect(await photoOf("garbled")).toMatchObject({ status: "failed", error: "unsupported" });
  });

  // #2056: the clip is a file of its own beside its poster's stills.
  it("PHO-7: a clip gone from the data directory comes again", async () => {
    const photo = await photoOf("short");
    const clip = resolvePhotoPath(mediaKey(photo?.id ?? "", "clip", "mp4"));
    rmSync(clip);
    expect(await sync()).toMatchObject({ outcome: "synced", added: 1, left: 0 });
    expect([...readFileSync(clip)]).toEqual([...FAKE_CLIP]);
    expect(await photoOf("short")).toMatchObject({ id: photo?.id, status: "ready", kind: "video" });
  });

  it("PHO-7: never makes a clip's poster larger for a larger display", async () => {
    await db.photo.updateMany({ where: { kind: "video" }, data: { displaySize: 1 } });
    expect(await sync()).toMatchObject({ outcome: "synced", enlarged: 0, larger: 0 });
  });

  it("PHO-7: turned off, the clips leave the library with their files, and the photos stay", async () => {
    const clips = await db.photo.findMany({ where: { kind: "video", status: "ready" } });
    expect(clips).toHaveLength(2);
    expect(await setImmichVideos(db, admin, false)).toMatchObject({
      videos: false,
      skippedVideos: 0,
    });
    expect(await sync()).toMatchObject({ outcome: "synced", added: 0, left: 3 });
    for (const clip of clips) {
      expect(
        (await db.photo.findUniqueOrThrow({ where: { id: clip.id } })).deletedAt,
      ).not.toBeNull();
      expect(existsSync(resolvePhotoPath(mediaKey(clip.id, "clip", "mp4")))).toBe(false);
    }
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
