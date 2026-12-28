// photo-choice.test.ts: the photo Home's photos card shows: Recently added's in the server's order, the library's
// newest while there are none, never one it can't show, and each in turn.

import { Temporal, type Photo } from "@app/shared";
import { describe, expect, it } from "vitest";
import { cardPhotos, showablePhotos } from "./photo-choice";

/**
 * A processed library photo.
 *
 * @param id - Its id.
 * @param added - When it was added.
 * @param extra - Fields that differ from a ready, shown photo.
 * @returns The photo.
 */
function photo(id: string, added: string, extra: Partial<Photo> = {}): Photo {
  return {
    id,
    status: "ready",
    error: null,
    source: "immich",
    caption: null,
    takenAt: null,
    createdAt: Temporal.Instant.from(added),
    width: 1600,
    height: 1200,
    displayUrl: `/api/v1/media/${id}.display.webp`,
    thumbUrl: `/api/v1/media/${id}.thumb.webp`,
    kind: "image",
    clipUrl: null,
    durationMs: null,
    hidden: false,
    ...extra,
  };
}

const ids = (photos: readonly Photo[]) => photos.map((entry) => entry.id);

describe("showablePhotos", () => {
  // An adult's library lists hidden photos; Home shows none of them, nor one that failed to render.
  it("leaves out photos that are hidden, failed, or without a display rendition", () => {
    const photos = [
      photo("a", "2031-03-12T09:00:00Z"),
      photo("b", "2031-03-12T09:00:00Z", { hidden: true }),
      photo("d", "2031-03-12T09:00:00Z", { status: "failed", error: "corrupt", displayUrl: null }),
      photo("e", "2031-03-12T09:00:00Z", { displayUrl: null }),
    ];
    expect(ids(showablePhotos(photos))).toEqual(["a"]);
  });
});

describe("cardPhotos", () => {
  // The server orders and cuts Recently added's page by when photos were added (`order=added`), so the card keeps that
  // order: re-sorting here would only sort a page it can't widen.
  it("DASH-1: keeps Recently added's order, the server's latest added first, leaving out what it can't show", () => {
    const recent = [
      photo("old-just-added", "2031-03-12T10:00:00Z", {
        takenAt: Temporal.Instant.from("2015-07-04T12:00:00Z"),
      }),
      photo("hidden", "2031-03-11T10:00:00Z", { hidden: true }),
      photo("taken-today", "2031-03-10T09:00:00Z", {
        takenAt: Temporal.Instant.from("2031-03-12T08:00:00Z"),
      }),
    ];
    expect(ids(cardPhotos(recent, undefined))).toEqual(["old-just-added", "taken-today"]);
  });

  it("DASH-1: takes the library's newest, in its order, while Recently added has none to show", () => {
    const library = [photo("b", "2031-01-02T09:00:00Z"), photo("a", "2031-01-03T09:00:00Z")];
    expect(ids(cardPhotos([], library))).toEqual(["b", "a"]);
    expect(
      ids(cardPhotos([photo("x", "2031-03-12T09:00:00Z", { hidden: true })], library)),
    ).toEqual(["b", "a"]);
    // Recently added's own photos win over the library's.
    expect(ids(cardPhotos([photo("x", "2031-03-12T09:00:00Z")], library))).toEqual(["x"]);
  });

  it("DASH-1: is none while neither has a photo to show", () => {
    expect(cardPhotos(undefined, undefined)).toEqual([]);
    expect(
      cardPhotos([], [photo("w", "2031-03-12T09:00:00Z", { status: "failed", displayUrl: null })]),
    ).toEqual([]);
  });
});
