// album-address.test.ts: Photos' address for an album, and telling an album that has gone from an empty one or a
// failed read.

import { ApiError } from "@app/shared";
import { describe, expect, it } from "vitest";
import { albumAddress, isGoneAlbum } from "./album-address";

describe("albumAddress", () => {
  it("PHO-5: sets, replaces, or drops the album and keeps the rest of the query", () => {
    expect(albumAddress("/app/photos", "", "a1")).toBe("/app/photos?album=a1");
    expect(albumAddress("/app/photos", "?album=a1", "a2")).toBe("/app/photos?album=a2");
    expect(albumAddress("/app/photos", "?album=a1", null)).toBe("/app/photos");
    expect(albumAddress("/display/photos", "members=m1&album=a1", null)).toBe(
      "/display/photos?members=m1",
    );
  });
});

describe("isGoneAlbum", () => {
  const notFound = new ApiError({
    type: "about:blank",
    title: "Not Found",
    status: 404,
    code: "not_found",
  });

  // #1407: an album id that doesn't exist answered 404, and the screen said "No photos in this album yet."
  it("PHO-5: is true for an album the library answers 404 for", () => {
    expect(isGoneAlbum("a1", notFound)).toBe(true);
  });

  it("is false for the whole library, another failure, or no failure", () => {
    expect(isGoneAlbum(null, notFound)).toBe(false);
    expect(
      isGoneAlbum(
        "a1",
        new ApiError({
          type: "about:blank",
          title: "Bad Gateway",
          status: 502,
          code: "unavailable",
        }),
      ),
    ).toBe(false);
    expect(isGoneAlbum("a1", new TypeError("Failed to fetch"))).toBe(false);
    expect(isGoneAlbum("a1", null)).toBe(false);
  });
});
