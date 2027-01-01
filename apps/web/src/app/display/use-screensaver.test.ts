// use-screensaver.test.ts: how the screensaver reads its photos: every page of a source in order, each after the last,
// stopping on the last page or at ten; and what a display drops when photos leave the list.

import { ApiError, PROBLEM_CONTENT_TYPE, photoSchema, type Photo } from "@app/shared";
import { describe, expect, it } from "vitest";
import { addressesGone, allPhotos } from "./use-screensaver";

/**
 * A photo as the API sends it.
 *
 * @param n - Its number, which makes its id.
 * @returns The photo's JSON.
 */
function wirePhoto(n: number) {
  return {
    id: idOf(n),
    status: "ready",
    error: null,
    source: "immich",
    caption: null,
    takenAt: null,
    createdAt: "2024-04-01T12:00:00Z",
    width: 1600,
    height: 1200,
    displayUrl: `/api/v1/media/${idOf(n)}`,
    thumbUrl: `/api/v1/media/${idOf(n)}`,
    kind: "image",
    clipUrl: null,
    durationMs: null,
    hidden: false,
  };
}

/**
 * A photo's id from its number.
 *
 * @param n - The number.
 * @returns A UUID ending in it.
 */
function idOf(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

/**
 * A fake library of one photo per page, recording each request's query.
 *
 * @param pages - How many pages it has.
 * @returns The fetch, and the queries it was asked.
 */
function library(pages: number) {
  const asked: URLSearchParams[] = [];
  const fake = (input: RequestInfo | URL) => {
    const { searchParams } = new URL(
      input instanceof Request ? input.url : input,
      "http://display.test",
    );
    asked.push(searchParams);
    const after = searchParams.get("after");
    const page = after === null ? 1 : Number(after.slice(-12)) + 1;
    const body = { photos: [wirePhoto(page)], next: page < pages ? idOf(page) : null };
    return Promise.resolve(Response.json(body));
  };
  return { fetch: fake, asked };
}

describe("allPhotos", () => {
  it("PHO-3: reads every page of an album in order, each after the last, until the last page", async () => {
    const { fetch, asked } = library(3);
    const photos = await allPhotos("album-1", new AbortController().signal, fetch);
    expect(photos.map((photo) => photo.id)).toEqual([idOf(1), idOf(2), idOf(3)]);
    expect(asked.map((query) => query.get("after"))).toEqual([null, idOf(1), idOf(2)]);
    expect(asked.every((query) => query.get("album") === "album-1")).toBe(true);
    expect(asked.every((query) => query.get("limit") === "100")).toBe(true);
  });

  it("PHO-3: reads the whole library without an album, and stops at ten pages", async () => {
    const { fetch, asked } = library(15);
    const photos = await allPhotos(null, new AbortController().signal, fetch);
    expect(photos).toHaveLength(10);
    expect(asked).toHaveLength(10);
    expect(asked.some((query) => query.has("album"))).toBe(false);
  });

  // A display's settings keep the id of an album that was unchosen. Its photos must leave the list, and it mustn't hold
  // up the other albums' answers, which decide what the display drops.
  it("PHO-4: has no photos for an album that has gone", async () => {
    const gone = () =>
      Promise.resolve(
        Response.json(
          { type: "about:blank", title: "Not found", status: 404, code: "not_found" },
          { status: 404, headers: { "Content-Type": PROBLEM_CONTENT_TYPE } },
        ),
      );
    const { signal } = new AbortController();
    await expect(allPhotos("album-1", signal, gone)).resolves.toEqual([]);
  });

  it("fails on a proxy's own 404, so a restart never empties the list", async () => {
    const proxy = () => Promise.resolve(new Response("404 page not found", { status: 404 }));
    const { signal } = new AbortController();
    await expect(allPhotos("album-1", signal, proxy)).rejects.toThrow(ApiError);
  });
});

describe("addressesGone", () => {
  const [a, b, c] = [1, 2, 3].map((n) =>
    photoSchema.parse({
      ...wirePhoto(n),
      displayUrl: `/${String(n)}.display`,
      thumbUrl: `/${String(n)}.thumb`,
      ...(n === 2 ? { kind: "video", clipUrl: "/2.clip", durationMs: 9_000 } : {}),
    }),
  ) as [Photo, Photo, Photo];

  it("PHO-4: is every file of each photo that left: both stills, and a clip's video", () => {
    expect(addressesGone([a, b, c], [c])).toEqual([
      "/1.display",
      "/1.thumb",
      "/2.display",
      "/2.thumb",
      "/2.clip",
    ]);
  });

  it("is nothing when photos were only added, moved, or given a caption", () => {
    expect(addressesGone([a, b], [c, { ...b, caption: "The lake" }, a])).toEqual([]);
    expect(addressesGone([], [a])).toEqual([]);
  });
});
