// route.int.test.ts: GET /api/v1/media/:key: 401 without credentials; every role and a display get a photo's rendition
// with its type, length, private immutable caching, ETag, nosniff, sandbox, and inline disposition.

// 304 for a current copy; 404 for an unknown, deleted, or hidden photo, a rendition the row doesn't name, and a missing
// file; 400 for a malformed key; and a photo the import pipeline stored is served as WebP. A video's clip is served
// whole or in ranges.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { createMediaTicket, getDb, sniffImage, storeRecipePhoto, writePhotoFiles } from "@app/core";
import { mediaKey } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));
vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  return { ...fs, createReadStream: vi.fn(fs.createReadStream) };
});

let seed: EventSeed;
const BYTES = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]);
const ids = {
  shown: "0190f3a0-0000-7000-8000-000000000001",
  hidden: "0190f3a0-0000-7000-8000-000000000002",
  deleted: "0190f3a0-0000-7000-8000-000000000003",
  noFile: "0190f3a0-0000-7000-8000-000000000004",
  unknown: "0190f3a0-0000-7000-8000-000000000005",
  video: "0190f3a0-0000-7000-8000-000000000006",
  hiddenVideo: "0190f3a0-0000-7000-8000-000000000007",
};
// A clip of 100 bytes, each its own offset, so a range's body shows which bytes it holds.
const CLIP = Uint8Array.from({ length: 100 }, (_, index) => index);

/**
 * A recipe photo row, its display and thumb keys in WebP.
 *
 * @param id - The photo's id.
 * @param extra - Fields over the defaults.
 * @param extra.hidden - Whether it is hidden.
 * @param extra.deletedAt - When it was deleted.
 * @returns Resolves once it's stored.
 */
async function photo(id: string, extra: { hidden?: boolean; deletedAt?: Date } = {}) {
  await getDb().photo.create({
    data: {
      id,
      displayKey: mediaKey(id, "display", "webp"),
      thumbKey: mediaKey(id, "thumb", "webp"),
      width: 1200,
      height: 800,
      source: "recipe",
      ...extra,
    },
  });
}

/**
 * A short video from Immich: its poster's stills and its clip.
 *
 * @param id - The photo's id.
 * @param hidden - Whether it is hidden.
 * @returns Resolves once its row and files are stored.
 */
async function video(id: string, hidden = false) {
  await getDb().photo.create({
    data: {
      id,
      displayKey: mediaKey(id, "display", "webp"),
      thumbKey: mediaKey(id, "thumb", "webp"),
      source: "immich",
      sourceRef: `immich-${id}`,
      kind: "video",
      durationMs: 12_000,
      hidden,
    },
  });
  await writePhotoFiles(id, [
    { key: mediaKey(id, "display", "webp"), bytes: BYTES },
    { key: mediaKey(id, "thumb", "webp"), bytes: BYTES },
    { key: mediaKey(id, "clip", "mp4"), bytes: CLIP },
  ]);
}

beforeAll(async () => {
  seed = await seedCalendar();
  await video(ids.video);
  await video(ids.hiddenVideo, true);
  await photo(ids.shown);
  await photo(ids.hidden, { hidden: true });
  await photo(ids.deleted, { deletedAt: new Date() });
  await photo(ids.noFile);
  for (const id of [ids.shown, ids.hidden, ids.deleted]) {
    await writePhotoFiles(id, [
      { key: mediaKey(id, "display", "webp"), bytes: BYTES },
      { key: mediaKey(id, "thumb", "webp"), bytes: BYTES.subarray(0, 4) },
      { key: mediaKey(id, "display", "png"), bytes: BYTES },
    ]);
  }
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

const get = (key: string, options: Parameters<typeof call>[3] = { principal: seed.adult }) =>
  call(GET, "GET", `/api/v1/media/${key}`, { ...options, params: { key } });

describe("GET /api/v1/media/:key", () => {
  it("answers 401 without credentials", async () => {
    expect((await get(mediaKey(ids.shown, "display", "webp"), {})).status).toBe(401);
  });

  it("MEAL-3: sends a rendition to every role but the contributor, and a display, with its headers", async () => {
    const key = mediaKey(ids.shown, "display", "webp");
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      const response = await get(key, { principal });
      expect(response.status).toBe(200);
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(BYTES);
    }
    // A recipe's photo isn't one a contributor sees (APP-5, #593).
    expect((await get(key, { principal: seed.contributor })).status).toBe(404);
    const response = await get(key);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "image/webp",
      "content-length": String(BYTES.length),
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "content-disposition": "inline",
      "accept-ranges": "bytes",
    });
    expect(response.headers.get("etag")).toMatch(/^"[0-9a-f]+-[0-9a-f]+"$/);
    await response.body?.cancel();
  });

  it("APP-6: opens a photo with an app's media ticket instead of credentials, until the app is signed out", async () => {
    if (seed.adult.kind !== "user") throw new Error("The seeded adult signs in.");
    const token = "lantern_app_phone";
    const app = await getDb().appToken.create({
      data: {
        userId: seed.adult.userId,
        name: "Phone",
        tokenHash: createHash("sha256").update(token).digest("hex"),
      },
    });
    const { ticket } = await createMediaTicket(
      getDb(),
      new Headers({ authorization: `Bearer ${token}` }),
    );
    const key = mediaKey(ids.shown, "display", "webp");
    const withTicket = (value: string) =>
      call(GET, "GET", `/api/v1/media/${key}?ticket=${encodeURIComponent(value)}`, {
        params: { key },
      });
    const opened = await withTicket(ticket);
    expect(opened.status).toBe(200);
    await opened.body?.cancel();
    expect((await withTicket(`${ticket}x`)).status).toBe(401);
    // Signing the phone out ends its tickets at once.
    await getDb().appToken.update({ where: { id: app.id }, data: { revokedAt: new Date() } });
    expect((await withTicket(ticket)).status).toBe(401);
  });

  it("answers 304 for the copy the browser has", async () => {
    const key = mediaKey(ids.shown, "thumb", "webp");
    const first = await get(key);
    const etag = first.headers.get("etag") ?? "";
    await first.body?.cancel();
    const again = await get(key, { principal: seed.adult, headers: { "If-None-Match": etag } });
    expect(again.status).toBe(304);
    expect(again.headers.get("etag")).toBe(etag);
    expect(await again.text()).toBe("");
  });

  // Next.js answers a HEAD with this handler's headers and drops the body unread, so a file opened for it would stay
  // open until the process stops.
  it("PHO-2: opens no file for a HEAD, or for a browser whose copy is current", async () => {
    vi.mocked(createReadStream).mockClear();
    const key = mediaKey(ids.video, "clip", "mp4");
    const ask = (headers: Record<string, string>) =>
      call(GET, "HEAD", `/api/v1/media/${key}`, {
        principal: seed.adult,
        headers,
        params: { key },
      });
    const whole = await ask({});
    expect(whole.headers.get("content-length")).toBe("100");
    expect((await ask({ Range: "bytes=10-19" })).headers.get("content-length")).toBe("10");
    expect((await ask({ "If-None-Match": whole.headers.get("etag") ?? "" })).status).toBe(304);
    expect(createReadStream).not.toHaveBeenCalled();
    // The same answer's body still opens the file once someone reads it.
    expect(new Uint8Array(await whole.arrayBuffer())).toEqual(CLIP);
    expect(createReadStream).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an unknown photo", mediaKey(ids.unknown, "display", "webp")],
    ["a hidden photo", mediaKey(ids.hidden, "display", "webp")],
    ["a deleted photo", mediaKey(ids.deleted, "display", "webp")],
    ["a missing file", mediaKey(ids.noFile, "display", "webp")],
    ["the kept original, which the route doesn't serve", mediaKey(ids.shown, "display", "png")],
    ["a clip of a photo that isn't a video", mediaKey(ids.shown, "clip", "mp4")],
    ["a hidden video's clip", mediaKey(ids.hiddenVideo, "clip", "mp4")],
  ])("answers 404 for %s", async (_name, key) => {
    expect((await get(key)).status).toBe(404);
  });

  it.each([
    "not-a-key",
    `..%2F${ids.shown}.display.webp`,
    `${ids.shown}.display.svg`,
    `${ids.video}.clip.webp`,
    `${ids.video}.display.mp4`,
  ])("answers 400 for the malformed key %j", async (key) => {
    expect((await get(key)).status).toBe(400);
  });

  it("MEAL-3: serves a photo the import pipeline stored", async () => {
    const jpeg = await sharp({
      create: { width: 900, height: 600, channels: 3, background: "#aa6633" },
    })
      .jpeg()
      .toBuffer();
    const stored = await storeRecipePhoto(getDb(), new Uint8Array(jpeg), {
      sourceRef: "https://kitchen.example.com/img/soup.jpg",
    });
    const response = await get(stored.thumbKey);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(sniffImage(new Uint8Array(await response.arrayBuffer()))).toBe("webp");
  }, 30_000);

  describe("a clip", () => {
    const key = mediaKey(ids.video, "clip", "mp4");
    const ranged = (range: string, headers: Record<string, string> = {}) =>
      get(key, { principal: seed.display, headers: { Range: range, ...headers } });

    it("PHO-7: is sent whole to the household and a display, as an MP4", async () => {
      for (const principal of [seed.admin, seed.child, seed.display, seed.contributor]) {
        const response = await get(key, { principal });
        expect(response.status).toBe(200);
        expect(Object.fromEntries(response.headers)).toMatchObject({
          "content-type": "video/mp4",
          "content-length": "100",
          "accept-ranges": "bytes",
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'; sandbox",
        });
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(CLIP);
      }
    });

    it.each([
      ["a range", "bytes=10-19", 10, 19],
      ["an open-ended range", "bytes=90-", 90, 99],
      ["the last bytes", "bytes=-5", 95, 99],
      ["a range past the end, cut to it", "bytes=98-1000", 98, 99],
    ])("PHO-7: sends %s as a 206", async (_name, range, start, end) => {
      const response = await ranged(range);
      expect(response.status).toBe(206);
      expect(response.headers.get("content-range")).toBe(
        `bytes ${String(start)}-${String(end)}/100`,
      );
      expect(response.headers.get("content-length")).toBe(String(end - start + 1));
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(CLIP.subarray(start, end + 1));
    });

    it("PHO-7: answers a range wholly past the end with a 416 naming the size", async () => {
      const response = await ranged("bytes=100-199");
      expect(response.status).toBe(416);
      expect(response.headers.get("content-range")).toBe("bytes */100");
      expect(await response.text()).toBe("");
    });

    // RFC 9110 lets a server ignore a range it can't read; sending the whole file keeps the video playing.
    it("PHO-7: sends the whole clip for a range it doesn't read, or under an If-Range for another copy", async () => {
      const current = (await get(key)).headers.get("etag") ?? "";
      for (const response of [
        await ranged("bytes=0-9,20-29"),
        await ranged("bytes=9-0"),
        await ranged("bytes=0-9", { "If-Range": '"stale"' }),
      ]) {
        expect(response.status).toBe(200);
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(CLIP);
      }
      const matching = await ranged("bytes=0-9", { "If-Range": current });
      expect(matching.status).toBe(206);
      await matching.body?.cancel();
    });
  });
});
