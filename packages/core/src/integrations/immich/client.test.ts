// client.test.ts: the Immich client against the fake: each call, both search forms, and each way a call fails.

import { describe, expect, it } from "vitest";
import { BodyTooLargeError } from "../../net/read-body";
import { createImmichClient, durationMsOf, immichApiBase, type ImmichConnection } from "./client";
import { FAKE_CLIP, fakeImmich, type FakeAsset } from "./test-support";

const ALBUM = "0b6a3c8e-2f0d-4c1a-9a51-6f1e2d3c4b5a";
const OTHER = "1c7b4d9f-3a1e-4d2b-8b62-7a2f3e4d5c6b";
const CONNECTION: ImmichConnection = { address: "http://immich.local:2283", apiKey: "fake-key" };

/**
 * Assets for an album, numbered.
 *
 * @param count - How many.
 * @param extra - Fields every one takes.
 * @returns The assets.
 */
function assets(count: number, extra: Partial<FakeAsset> = {}): FakeAsset[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `asset-${String(index).padStart(4, "0")}`,
    albumIds: [ALBUM],
    ...extra,
  }));
}

/**
 * The code a failed call threw.
 *
 * @param call - The call.
 * @returns Its error's code.
 */
async function codeOf(call: Promise<unknown>): Promise<string | undefined> {
  const error = await call.then(
    () => undefined,
    (thrown: unknown) => thrown as { code?: string },
  );
  return error?.code;
}

describe("immichApiBase", () => {
  it("adds /api when it's missing, and drops trailing slashes", () => {
    expect(immichApiBase("http://immich.local:2283")).toBe("http://immich.local:2283/api");
    expect(immichApiBase(" https://photos.example/api/ ")).toBe("https://photos.example/api");
    expect(immichApiBase("https://example.com/immich/")).toBe("https://example.com/immich/api");
  });
});

describe("the Immich client", () => {
  it("PHO-1: reads the version without the key, and refuses a server before 2.0", async () => {
    const immich = fakeImmich();
    const client = createImmichClient(CONNECTION, { fetch: immich.fetch });
    expect(await client.version()).toEqual({ major: 3, minor: 3, patch: 5 });
    expect(immich.state.requests[0]).toMatchObject({ path: "/server/version", keyed: false });
    immich.state.version = { major: 1, minor: 135, patch: 3 };
    expect(await codeOf(client.version())).toBe("immich_unsupported");
  });

  it("PHO-1: lists the albums, and answers a wrong key or a missing permission as unauthorized", async () => {
    const immich = fakeImmich({
      albums: [{ id: ALBUM, name: "Camping trip" }],
      assets: assets(2),
    });
    const client = createImmichClient(CONNECTION, { fetch: immich.fetch });
    const [album] = await client.albums();
    expect(album).toMatchObject({
      id: ALBUM,
      name: "Camping trip",
      assetCount: 2,
      thumbnailAssetId: "asset-0000",
    });
    expect(album?.updatedAt.toString()).toBe("2031-03-01T10:00:00Z");
    const wrong = createImmichClient({ ...CONNECTION, apiKey: "nope" }, { fetch: immich.fetch });
    expect(await codeOf(wrong.albums())).toBe("immich_unauthorized");
    immich.state.fail = { path: "/albums", status: 403 };
    expect(await codeOf(client.albums())).toBe("immich_unauthorized");
  });

  // 3.2 deprecated the old search fields; a server from 3.2 gets the filter and cursor, so one that drops the old
  // fields still works.
  it("PHO-1: reads every page of an album with 3.2's filter and cursor, photos only", async () => {
    const immich = fakeImmich({
      assets: [
        ...assets(501, { description: "  Lake  " }),
        { id: "clip", albumIds: [ALBUM], type: "VIDEO" },
        { id: "locked", albumIds: [ALBUM], visibility: "locked" },
        { id: "motion", albumIds: [ALBUM], visibility: "hidden" },
        { id: "shelved", albumIds: [ALBUM], visibility: "archive", description: " " },
        { id: "elsewhere", albumIds: [OTHER] },
      ],
    });
    const client = createImmichClient(CONNECTION, { fetch: immich.fetch });
    const found = await client.albumAssets(ALBUM);
    expect(found.map((asset) => asset.id)).toEqual([
      ...assets(501).map((asset) => asset.id),
      "shelved",
    ]);
    expect(found[0]).toMatchObject({
      caption: "Lake",
      checksum: "sum-asset-0000",
      mimeType: "image/jpeg",
    });
    expect(found[0]?.takenAt.toString()).toBe("2031-02-14T09:30:00Z");
    expect(found.at(-1)?.caption).toBeNull();
    const searches = immich.state.requests.filter((request) => request.path === "/search/metadata");
    expect(searches.map((request) => request.body)).toEqual([
      { filter: { albumIds: { any: [ALBUM] }, type: { eq: "IMAGE" } }, size: 500, withExif: true },
      {
        filter: { albumIds: { any: [ALBUM] }, type: { eq: "IMAGE" } },
        size: 500,
        withExif: true,
        cursor: "500",
      },
    ]);
  });

  it("PHO-1: reads an album from a 2.x server with the page form, which refuses the filter", async () => {
    const immich = fakeImmich({ version: { major: 2, minor: 5, patch: 6 }, assets: assets(501) });
    const client = createImmichClient(CONNECTION, { fetch: immich.fetch });
    expect(await client.albumAssets(ALBUM)).toHaveLength(501);
    const pages = immich.state.requests
      .filter((request) => request.path === "/search/metadata")
      .map((request) => (request.body as { page: number }).page);
    expect(pages).toEqual([1, 2]);
  });

  // The bug this guards against (#1359): paging stopped at the cap without a word, and the sync then took out every
  // photo past the cut.
  it("PHO-1: fails an album still paging past the last page read, or naming a page again, rather than answer part", async () => {
    const immich = fakeImmich({ assets: assets(2) });
    let token = 0;
    /**
     * The fake's fetch, its searches always naming a next page.
     *
     * @param repeat - Names the same page each time, rather than a new one.
     * @returns The fetch.
     */
    const endless =
      (repeat: boolean): typeof fetch =>
      async (input, init) => {
        const response = await immich.fetch(input, init);
        const url = input instanceof Request ? input.url : input.toString();
        if (!url.endsWith("/search/metadata")) return response;
        const answer = (await response.json()) as { assets: Record<string, unknown> };
        token += 1;
        const nextCursor = repeat ? "again" : String(token);
        return Response.json({ ...answer, assets: { ...answer.assets, nextCursor } });
      };
    const searches = () =>
      immich.state.requests.filter((request) => request.path === "/search/metadata").length;

    const paging = createImmichClient(CONNECTION, { fetch: endless(false) });
    expect(await codeOf(paging.albumAssets(ALBUM))).toBe("immich_bad_response");
    expect(searches()).toBe(100);
    const repeating = createImmichClient(CONNECTION, { fetch: endless(true) });
    expect(await codeOf(repeating.albumAssets(ALBUM))).toBe("immich_bad_response");
    expect(searches()).toBe(102);
  });

  // EXIF gives the file's own size, which for a phone held upright is on its side; the viewer draws by these.
  it("PHO-4: gives a photo's size as it's seen, and whether Immich has made its preview", async () => {
    const immich = fakeImmich({
      assets: [
        { id: "upright", albumIds: [ALBUM], width: 4032, height: 3024, orientation: "6" },
        { id: "flat", albumIds: [ALBUM], width: 4032, height: 3024, orientation: "3" },
        { id: "new", albumIds: [ALBUM], hasPreview: false },
      ],
    });
    // 2.0 gives only the EXIF's size; from 2.5 the photo's own comes too.
    for (const version of [
      { major: 2, minor: 0, patch: 0 },
      { major: 3, minor: 3, patch: 5 },
    ]) {
      immich.state.version = version;
      const found = await createImmichClient(CONNECTION, { fetch: immich.fetch }).albumAssets(
        ALBUM,
      );
      expect(
        found.map(({ id, width, height, hasPreview }) => ({ id, width, height, hasPreview })),
      ).toEqual([
        { id: "upright", width: 3024, height: 4032, hasPreview: true },
        { id: "flat", width: 4032, height: 3024, hasPreview: true },
        { id: "new", width: null, height: null, hasPreview: false },
      ]);
    }
  });

  it("PHO-1: fetches a photo's preview and original, and answers one Immich lost as not found", async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const immich = fakeImmich({
      assets: [{ id: "pic", albumIds: [ALBUM], bytes, mimeType: "image/heic" }],
    });
    const client = createImmichClient(CONNECTION, { fetch: immich.fetch });
    const preview = await client.image("pic", "preview");
    expect([...preview.bytes]).toEqual([...bytes]);
    expect(preview.contentType).toBe("image/jpeg");
    expect((await client.image("pic", "original")).contentType).toBe("image/heic");
    expect(immich.state.requests.map((request) => request.path)).toEqual([
      "/assets/pic/thumbnail?size=preview",
      "/assets/pic/original",
    ]);
    expect(await codeOf(client.image("gone", "preview"))).toBe("immich_not_found");
    expect(await codeOf(client.image("gone", "original"))).toBe("immich_not_found");
  });

  // Each server's search takes one type, so videos are a second search, read after the photos.
  it("PHO-7: reads an album's videos too when asked, with their length in either of Immich's forms", async () => {
    const immich = fakeImmich({
      assets: [
        { id: "pic", albumIds: [ALBUM] },
        { id: "clip", albumIds: [ALBUM], type: "VIDEO", duration: 8_400 },
        { id: "old-clip", albumIds: [ALBUM], type: "VIDEO", duration: "0:00:12.500000" },
        { id: "unmeasured", albumIds: [ALBUM], type: "VIDEO", duration: null },
      ],
    });
    const client = createImmichClient(CONNECTION, { fetch: immich.fetch });
    expect((await client.albumAssets(ALBUM)).map((asset) => asset.id)).toEqual(["pic"]);
    const found = await client.albumAssets(ALBUM, { videos: true });
    expect(found.map(({ id, kind, durationMs }) => ({ id, kind, durationMs }))).toEqual([
      { id: "pic", kind: "image", durationMs: null },
      { id: "clip", kind: "video", durationMs: 8_400 },
      { id: "old-clip", kind: "video", durationMs: 12_500 },
      { id: "unmeasured", kind: "video", durationMs: null },
    ]);
    const types = immich.state.requests
      .filter((request) => request.path === "/search/metadata")
      .map((request) => (request.body as { filter: { type: { eq: string } } }).filter.type.eq);
    expect(types).toEqual(["IMAGE", "IMAGE", "VIDEO"]);
  });

  it("PHO-7: fetches a video's playback encoding, and answers one Immich lost as not found", async () => {
    const immich = fakeImmich({ assets: [{ id: "clip", albumIds: [ALBUM], type: "VIDEO" }] });
    const client = createImmichClient(CONNECTION, { fetch: immich.fetch });
    const clip = await client.clip("clip");
    expect([...clip.bytes]).toEqual([...FAKE_CLIP]);
    expect(clip.contentType).toBe("video/mp4");
    expect(immich.state.requests.map((request) => request.path)).toEqual([
      "/assets/clip/video/playback",
    ]);
    expect(await codeOf(client.clip("gone"))).toBe("immich_not_found");
  });

  it("PHO-8: says whether an asset is in the trash, and fails on an answer that doesn't say", async () => {
    const immich = fakeImmich({
      assets: [
        { id: "kept", albumIds: [] },
        { id: "trashed", albumIds: [], isTrashed: true },
        { id: "locked", albumIds: [], visibility: "locked" },
      ],
    });
    const client = createImmichClient(CONNECTION, { fetch: immich.fetch });
    expect(await client.isTrashed("kept")).toBe(false);
    expect(await client.isTrashed("trashed")).toBe(true);
    expect(await codeOf(client.isTrashed("locked"))).toBe("immich_not_found");
    expect(await codeOf(client.isTrashed("gone"))).toBe("immich_not_found");
    for (const answer of [{ id: "kept" }, { id: "another", isTrashed: false }]) {
      const unclear = createImmichClient(CONNECTION, {
        fetch: () => Promise.resolve(Response.json(answer)),
      });
      expect(await codeOf(unclear.isTrashed("kept"))).toBe("immich_bad_response");
    }
  });

  // Immich answers a missing album with a 400 from its access check, not a 404; the sync must still see it as gone.
  it("PHO-1: answers an album deleted in Immich as not found", async () => {
    const immich = fakeImmich({ assets: assets(1) });
    const client = createImmichClient(CONNECTION, { fetch: immich.fetch });
    expect(await codeOf(client.albumAssets(OTHER))).toBe("immich_not_found");
  });

  it("answers a network failure, a timeout, and a server error as unreachable", async () => {
    const down = createImmichClient(CONNECTION, {
      fetch: () => Promise.reject(new TypeError("fetch failed")),
    });
    expect(await codeOf(down.albums())).toBe("immich_unreachable");
    const slow = createImmichClient(CONNECTION, {
      fetch: () => Promise.reject(new DOMException("The operation timed out.", "TimeoutError")),
    });
    expect(await codeOf(slow.albums())).toBe("immich_unreachable");
    const immich = fakeImmich({ fail: { path: "/albums", status: 502 } });
    expect(await codeOf(createImmichClient(CONNECTION, { fetch: immich.fetch }).albums())).toBe(
      "immich_unreachable",
    );
  });

  it("PHO-1: answers a 404 for the version or the album list as an address that isn't Immich's (#2100)", async () => {
    // A mistyped name that wildcard DNS sends to a proxy: every path is its 404, and nothing there is Immich.
    const proxy = createImmichClient(CONNECTION, {
      fetch: () => Promise.resolve(new Response("404 page not found", { status: 404 })),
    });
    expect(await codeOf(proxy.version())).toBe("immich_bad_response");
    expect(await codeOf(proxy.albums())).toBe("immich_bad_response");
  });

  it("answers a missing record as not found, and garbage, a body over its limit, or another 400 as a bad response", async () => {
    const answering = (response: () => Response) =>
      createImmichClient(CONNECTION, { fetch: () => Promise.resolve(response()) });
    // Immich's access check answers a record it doesn't have with a 400, not a 404.
    expect(
      await codeOf(
        answering(() =>
          Response.json({ message: "Not found or no album.read access" }, { status: 400 }),
        ).albums(),
      ),
    ).toBe("immich_not_found");
    expect(await codeOf(answering(() => new Response("<html>")).albums())).toBe(
      "immich_bad_response",
    );
    expect(await codeOf(answering(() => Response.json([{ id: 7 }])).albums())).toBe(
      "immich_bad_response",
    );
    expect(await codeOf(answering(() => new Response("x".repeat(17 * 1024 * 1024))).albums())).toBe(
      "immich_bad_response",
    );
    expect(await codeOf(answering(() => new Response("", { status: 400 })).albums())).toBe(
      "immich_bad_response",
    );
    // Only a body over its limit says so, for the sync to tell a file too large from a passing bad answer.
    const thrown = (call: Promise<unknown>) =>
      call.then(
        () => new Error("resolved"),
        (error: unknown) => error as Error,
      );
    const huge = await thrown(answering(() => new Response("x".repeat(17 * 1024 * 1024))).albums());
    expect(huge.cause).toBeInstanceOf(BodyTooLargeError);
    const limited = await thrown(answering(() => new Response("", { status: 429 })).albums());
    expect(limited).toMatchObject({ code: "immich_bad_response" });
    expect(limited.cause).toBeUndefined();
  });

  // fetch keeps custom headers across a redirect, so following one to another host would hand it the key.
  it("follows a redirect on the same host, and never one to another host", async () => {
    const immich = fakeImmich({ albums: [{ id: ALBUM, name: "Camping trip" }] });
    const seen: string[] = [];
    const proxied: typeof fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      seen.push(url.origin);
      if (url.protocol === "http:") {
        return Promise.resolve(
          new Response(null, {
            status: 308,
            headers: { location: url.href.replace("http:", "https:") },
          }),
        );
      }
      return immich.fetch(input, init);
    };
    const client = createImmichClient(CONNECTION, { fetch: proxied });
    expect(await client.albums()).toHaveLength(1);
    expect(seen).toEqual(["http://immich.local:2283", "https://immich.local:2283"]);
    const away = createImmichClient(CONNECTION, {
      fetch: () =>
        Promise.resolve(
          new Response(null, {
            status: 302,
            headers: { location: "https://elsewhere.example/api/albums" },
          }),
        ),
    });
    expect(await codeOf(away.albums())).toBe("immich_bad_response");
  });
});

describe("durationMsOf", () => {
  it("PHO-7: reads milliseconds and the 2.x clock form, and nothing else", () => {
    expect(durationMsOf(12_000)).toBe(12_000);
    expect(durationMsOf(1_234.6)).toBe(1_235);
    expect(durationMsOf("0:00:12.345678")).toBe(12_346);
    expect(durationMsOf("1:02:03.000000")).toBe(3_723_000);
    expect(durationMsOf("0:00:00")).toBe(0);
    for (const unreadable of [null, undefined, "", "12", "soon", Number.NaN]) {
      expect(durationMsOf(unreadable)).toBeNull();
    }
  });
});
