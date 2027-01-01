// live.int.test.ts: GET /api/v1/media/:key for a photo Immich has, against the fake Immich served on 127.0.0.1: what
// is asked of Immich and what of its answer goes on, who and what never makes Lantern ask, and how failures are told.

// Until the sync marks rows `immich`, only a synced photo whose file is gone is passed on, so both kinds are here.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { deriveKey, encryptSecret, getDb, uuidv7, writePhotoFiles } from "@app/core";
import { mediaKey, type MediaRendition } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "@/server/logger";
import {
  fakeImmich,
  serveFakeImmich,
  type ServedFake,
} from "../../../../../../../../packages/core/src/integrations/immich/test-support";
import { PRINCIPAL_HEADER, call, seedCalendar, type EventSeed } from "../../events/test-support";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

const db = getDb();
const PREVIEW = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
const THUMBNAIL = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 9]);
// A clip of 100 bytes that starts as an MP4 does, each other byte its own offset.
const CLIP = Uint8Array.from({ length: 100 }, (_, index) => index);
CLIP.set([0x66, 0x74, 0x79, 0x70], 4);

const immich = fakeImmich({
  assets: [
    { id: "beach", albumIds: [], preview: PREVIEW, thumbnail: THUMBNAIL },
    { id: "page", albumIds: [], preview: new TextEncoder().encode("<html>Sign in</html>") },
    { id: "swim", albumIds: [], type: "VIDEO", clip: CLIP },
  ],
});
const { state } = immich;
let served: ServedFake;
let seed: EventSeed;

type PhotoData = Parameters<typeof db.photo.create>[0]["data"];

/**
 * A photo's row as a sync left it, its file gone from the data directory.
 *
 * @param assetId - Its asset.
 * @param extra - Fields over the defaults.
 * @returns Its id.
 */
async function synced(assetId: string, extra: Partial<PhotoData> = {}): Promise<string> {
  const id = uuidv7();
  await db.photo.create({
    data: {
      id,
      displayKey: mediaKey(id, "display", "webp"),
      thumbKey: mediaKey(id, "thumb", "webp"),
      source: "immich",
      sourceRef: assetId,
      sourceChecksum: `sum-${assetId}`,
      ...extra,
    },
  });
  return id;
}

/**
 * Asks the route for a photo.
 *
 * @param id - The photo's id.
 * @param rendition - The size, or the clip.
 * @param headers - Extra request headers.
 * @param method - GET, or HEAD.
 * @returns The answer.
 */
function ask(
  id: string,
  rendition: MediaRendition = "display",
  headers: Record<string, string> = {},
  method = "GET",
): Promise<Response> {
  const key = mediaKey(id, rendition, rendition === "clip" ? "mp4" : "webp");
  return call(GET, method, `/api/v1/media/${key}`, {
    principal: seed.child,
    params: { key },
    headers,
  });
}

/**
 * Asks the route as Next.js does for a browser that may leave.
 *
 * @param id - The photo's id.
 * @param rendition - The size, or the clip.
 * @returns The answer on its way, and how the browser leaves.
 */
function leaving(id: string, rendition: "display" | "clip") {
  const browser = new AbortController();
  const key = mediaKey(id, rendition, rendition === "clip" ? "mp4" : "webp");
  const answer = GET(
    new Request(`http://localhost:3000/api/v1/media/${key}`, {
      headers: { [PRINCIPAL_HEADER]: JSON.stringify(seed.child) },
      signal: browser.signal,
    }),
    { params: Promise.resolve({ key }) },
  );
  // Next.js gives its own error as the reason, not a DOMException.
  const leave = () => {
    browser.abort(new Error("ResponseAborted"));
  };
  return { answer, leave };
}

/** Saves the connection to the fake, over any there is. */
async function connect() {
  const secret = process.env.APP_SECRET_KEY ?? "";
  const data = {
    address: served.address,
    apiKeyEncrypted: encryptSecret(deriveKey(secret, "immich-api-key"), state.apiKey),
    serverVersion: "3.3.5",
  };
  await db.immichServer.upsert({
    where: { singleton: true },
    create: { ...data, singleton: true },
    update: data,
  });
}

beforeAll(async () => {
  seed = await seedCalendar();
});

beforeEach(async () => {
  // A server of its own, since Lantern asks one that didn't answer nothing for a while.
  served = await serveFakeImmich(immich.handle);
  Object.assign(state, { fail: null, stall: null, lacks: [], ignoresRanges: false, closed: 0 });
  state.requests.length = 0;
  await connect();
  return () => served.close();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("GET /api/v1/media/:key, from Immich", () => {
  // First here, since it's told once per process. Through the real outbox, which drops a report it can't read silently.
  it("TEL-2: reports a synced photo's missing file, which Immich standing in would hide", async () => {
    vi.stubEnv("APP_TELEMETRY_URL", "http://reports.local");
    await db.household.updateMany({ data: { reportsAnsweredAt: new Date() } });
    expect((await ask(await synced("beach"))).status).toBe(200);
    expect((await ask(await synced("beach"))).status).toBe(200);
    await vi.waitFor(async () => {
      expect(await db.reportOutbox.findMany()).toMatchObject([
        { body: { report: { name: "MissingPhotoFiles", where: "/api/v1/media/:id" } } },
      ]);
    });
    vi.unstubAllEnvs();
  });

  it.each([
    ["a synced photo whose file is gone", {}],
    ["a photo marked as Immich's", { storage: "immich" }],
    ["an avatar chosen from Immich", { storage: "immich", source: "picture" }],
  ] as const)("PHO-2: passes on %s, its type from its own bytes", async (_name, extra) => {
    const id = await synced("beach", extra);
    const display = await ask(id);
    expect(display.status).toBe(200);
    expect(new Uint8Array(await display.arrayBuffer())).toEqual(PREVIEW);
    // Everything sent is written by Lantern: the key's name says WebP, and Immich's own headers stay behind.
    expect(Object.fromEntries(display.headers)).toEqual({
      "accept-ranges": "bytes",
      "cache-control": "private, max-age=31536000, immutable",
      "content-disposition": "inline",
      "content-length": "10",
      "content-security-policy": "default-src 'none'; sandbox",
      "content-type": "image/jpeg",
      etag: expect.stringMatching(/^"immich-[0-9a-f]{32}"$/) as string,
      "x-content-type-options": "nosniff",
    });
    const thumb = await ask(id, "thumb");
    expect(new Uint8Array(await thumb.arrayBuffer())).toEqual(THUMBNAIL);
    // Never the original, nor the full size, which can be it.
    expect(state.requests.map((request) => request.path)).toEqual([
      "/assets/beach/thumbnail?size=preview",
      "/assets/beach/thumbnail?size=thumbnail",
    ]);
  });

  it("PHO-2: asks Immich nothing for a picture that may not be sent, or that it never had", async () => {
    const live = await synced("beach");
    const key = mediaKey(live, "display", "webp");
    const anonymous = (query: string) =>
      call(GET, "GET", `/api/v1/media/${key}${query}`, { params: { key } });
    expect((await anonymous("")).status).toBe(401);
    expect((await anonymous("?ticket=forged")).status).toBe(401);
    const recipe = await synced("beach", { storage: "immich", source: "recipe" });
    const recipeKey = mediaKey(recipe, "display", "webp");
    const contributor = await call(GET, "GET", `/api/v1/media/${recipeKey}`, {
      principal: seed.contributor,
      params: { key: recipeKey },
    });
    expect(contributor.status).toBe(404);
    for (const extra of [
      { hidden: true },
      { deletedAt: new Date() },
      { status: "failed" },
      // The demo's photos, and uploads from before #653: a made-up asset id, and no sync ever fetched them.
      { sourceChecksum: null },
    ] as const) {
      expect((await ask(await synced("beach", extra))).status).toBe(404);
    }
    expect((await ask(live, "clip")).status).toBe(404);
    expect(state.requests).toEqual([]);
  });

  it("PHO-2: answers a HEAD and a browser whose copy is current without asking Immich", async () => {
    const id = await synced("beach");
    const head = await ask(id, "display", {}, "HEAD");
    expect(head.status).toBe(200);
    const etag = head.headers.get("etag") ?? "";
    const again = await ask(id, "display", { "If-None-Match": etag });
    expect(again.status).toBe(304);
    expect(again.headers.get("etag")).toBe(etag);
    expect(state.requests).toEqual([]);
    // Another file under the same key is another picture.
    await db.photo.update({ where: { id }, data: { sourceChecksum: "sum-other" } });
    expect((await ask(id, "display", { "If-None-Match": etag })).status).toBe(200);
  });

  it("PHO-1: shows a file that is here from here, and nothing without a connection", async () => {
    const kept = await synced("beach");
    const file = Uint8Array.from([0x52, 0x49, 0x46, 0x46]);
    await writePhotoFiles(kept, [{ key: mediaKey(kept, "display", "webp"), bytes: file }]);
    expect(new Uint8Array(await (await ask(kept)).arrayBuffer())).toEqual(file);
    await db.immichServer.deleteMany();
    expect((await ask(await synced("beach"))).status).toBe(404);
    expect(
      (await ask(await synced("beach", { storage: "immich" }), "display", {}, "HEAD")).status,
    ).toBe(404);
    expect(state.requests).toEqual([]);
  });

  // Immich plays a new video's own file until it has made its encoding, under the same asset and checksum.
  it("PHO-7: gives a clip nothing to keep it by, so no browser joins two encodings or keeps the first", async () => {
    const id = await synced("swim", { kind: "video", durationMs: 12_000 });
    const part = await ask(id, "clip", { Range: "bytes=0-49" });
    expect(part.status).toBe(206);
    for (const answer of [part, await ask(id, "clip"), await ask(id, "clip", {}, "HEAD")]) {
      expect(answer.headers.get("etag")).toBeNull();
      expect(answer.headers.get("cache-control")).toBe("private, no-cache");
      await answer.body?.cancel();
    }
    // The rest of a copy kept before, such as the stored file's, comes whole.
    const rest = await ask(id, "clip", { Range: "bytes=50-", "If-Range": '"64-1"' });
    expect(rest.status).toBe(200);
    expect(new Uint8Array(await rest.arrayBuffer())).toEqual(CLIP);
    // The poster is a still like any other.
    expect((await ask(id)).headers.get("cache-control")).toContain("immutable");
  });

  it("PHO-7: passes on a clip whole or in the range asked for, and no answer past its end is kept", async () => {
    const id = await synced("swim", { kind: "video", durationMs: 12_000 });
    const whole = await ask(id, "clip");
    expect(whole.status).toBe(200);
    expect(whole.headers.get("content-type")).toBe("video/mp4");
    expect(whole.headers.get("content-length")).toBe("100");
    expect(new Uint8Array(await whole.arrayBuffer())).toEqual(CLIP);
    for (const [range, start, end] of [
      ["bytes=10-19", 10, 19],
      ["bytes=90-", 90, 99],
      ["bytes=-5", 95, 99],
    ] as const) {
      const part = await ask(id, "clip", { Range: range });
      expect(part.status).toBe(206);
      expect(part.headers.get("content-range")).toBe(`bytes ${String(start)}-${String(end)}/100`);
      expect(new Uint8Array(await part.arrayBuffer())).toEqual(CLIP.subarray(start, end + 1));
    }
    expect(state.requests.map((request) => request.range)).toEqual([
      null,
      "bytes=10-19",
      "bytes=90-",
      "bytes=-5",
    ]);
    const past = await ask(id, "clip", { Range: "bytes=100-" });
    expect(past.status).toBe(416);
    expect(past.headers.get("content-range")).toBe("bytes */100");
    expect(past.headers.get("cache-control")).toBe("no-store");
    state.ignoresRanges = true;
    const ignored = await ask(id, "clip", { Range: "bytes=10-19" });
    expect(ignored.status).toBe(200);
    expect(ignored.headers.get("content-range")).toBeNull();
    await ignored.body?.cancel();
  });

  // The report of a failed image asks for one byte, whatever kind of picture it is.
  it("TEL-2: cuts a still to the range asked for", async () => {
    const part = await ask(await synced("beach"), "display", { Range: "bytes=0-0" });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 0-0/10");
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(PREVIEW.subarray(0, 1));
  });

  it.each([
    ["Immich is down", "beach", { path: "/assets", status: 503 }, 502, "immich_unreachable"],
    ["the key is refused", "beach", { path: "/assets", status: 403 }, 502, "immich_unauthorized"],
    ["Immich sends a page", "page", null, 502, "immich_bad_response"],
    ["Immich has no such photo", "gone", null, 404, "immich_not_found"],
  ])(
    "PHO-1: says so when %s, in an answer nothing keeps",
    async (_name, asset, fail, status, code) => {
      state.fail = fail;
      const answer = await ask(await synced(asset));
      expect(answer.status).toBe(status);
      expect(answer.headers.get("cache-control")).toBe("no-store");
      expect(answer.headers.get("etag")).toBeNull();
      expect(await answer.json()).toMatchObject({ code });
    },
  );

  // A proxy that asks people to sign in answers for Immich, with a page or by sending the browser elsewhere.
  it.each([
    ["a page", new Response("<html>Sign in</html>", { headers: { "content-type": "text/html" } })],
    ["a redirect", Response.redirect("https://sign-in.example/")],
  ])(
    "TEL-2: blames the household's setup, not Lantern, for %s in Immich's place",
    async (_name, page) => {
      await served.close();
      served = await serveFakeImmich(() => Promise.resolve(page.clone()));
      await connect();
      for (const rendition of ["display", "clip"] as const) {
        const answer = await ask(await synced("swim", { kind: "video" }), rendition);
        expect(answer.status).toBe(502);
        expect(await answer.json()).toMatchObject({ code: "immich_unreachable" });
      }
    },
  );

  it("HOST-1: asks no private address on a hosted install", async () => {
    process.env.APP_PLAN = "full";
    try {
      const answer = await ask(await synced("beach"));
      expect(answer.status).toBe(502);
      expect(state.requests).toEqual([]);
    } finally {
      delete process.env.APP_PLAN;
    }
  });

  it("PHO-2: closes Immich's answer when the browser leaves, and logs no error", async () => {
    const error = vi.spyOn(logger, "error");
    const photo = await synced("beach");
    state.stall = { path: "/assets/beach", body: false };
    const waiting = leaving(photo, "display");
    await vi.waitFor(() => {
      expect(state.requests).toHaveLength(1);
    });
    waiting.leave();
    await waiting.answer;
    await vi.waitFor(() => {
      expect(state.closed).toBe(1);
    });
    // A clip whose body nobody takes, as when the browser leaves before it's sent.
    const clip = await synced("swim", { kind: "video", durationMs: 12_000 });
    state.stall = { path: "/assets/swim", body: true };
    const unread = leaving(clip, "clip");
    const { body } = await unread.answer;
    unread.leave();
    await vi.waitFor(() => {
      expect(state.closed).toBe(2);
    });
    await expect(new Response(body).arrayBuffer()).rejects.toThrow();
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
    // It says nothing about Immich, so the next picture is asked for at once.
    state.stall = null;
    expect((await ask(photo)).status).toBe(200);
  });
});
