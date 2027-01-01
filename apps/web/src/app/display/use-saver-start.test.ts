// use-saver-start.test.ts: the playlist drawn up before the screensaver: only while the display rests, and the one the
// slideshow then starts with, unless the photos have changed.

import { Temporal, type Photo } from "@app/shared";
import { createElement, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PhotoSlideshow } from "@/components/photos/photo-slideshow";
import { isDrawnFrom, startSlideshow, type Slideshow } from "./slideshow";
import { useSaverStart } from "./use-saver-start";

const PHOTOS = ["a", "b", "c", "d", "e", "f"].map((id, index): Photo => ({
  id,
  status: "ready",
  error: null,
  source: "immich",
  caption: null,
  takenAt: Temporal.Instant.from(`2024-03-0${String(index + 1)}T12:00:00Z`),
  createdAt: Temporal.Instant.from("2024-04-01T12:00:00Z"),
  width: 1600,
  height: 1200,
  displayUrl: `/api/v1/media/${id}`,
  thumbUrl: `/api/v1/media/${id}`,
  kind: "image",
  clipUrl: null,
  durationMs: null,
  hidden: false,
}));

// What the hook gives a display in this state, on its first render.
function prepared(state: { resting: boolean; showing: boolean; photos?: Photo[] }) {
  const given: (Slideshow | null)[] = [];
  const Probe = () => {
    given.push(useSaverStart({ photos: PHOTOS, order: "shuffle", videos: true, ...state }));
    return null;
  };
  renderToStaticMarkup(createElement(Probe));
  return given.at(-1) ?? null;
}

// The photo a slideshow begins with.
function firstShown(photos: readonly Photo[], start: Slideshow): string | undefined {
  const html = renderToStaticMarkup(
    createElement(PhotoSlideshow, {
      photos,
      start,
      order: "date",
      slideMs: 1,
      fadeMs: 1,
      panZoom: false,
    }),
  );
  return /data-slide="current" data-photo="(\w+)"/.exec(html)?.[1];
}

describe("the next screensaver's playlist", () => {
  it("PHO-3: is drawn up once the display rests, from every photo", () => {
    const show = prepared({ resting: true, showing: false });
    expect(show !== null && isDrawnFrom(show, PHOTOS)).toBe(true);
  });

  it("isn't drawn up while someone uses the display, while the screensaver shows, or without photos", () => {
    expect(prepared({ resting: false, showing: false })).toBeNull();
    expect(prepared({ resting: true, showing: true })).toBeNull();
    expect(prepared({ resting: true, showing: false, photos: [] })).toBeNull();
  });

  // The order changed from another device during night mode, when nothing is drawn up again.
  it("isn't given once its order is no longer the display's", () => {
    const given: (Slideshow | null)[] = [];
    const Probe = () => {
      const [changed, setChanged] = useState(false);
      const order = changed ? "date" : "shuffle";
      given.push(
        useSaverStart({ photos: PHOTOS, order, videos: true, resting: !changed, showing: false }),
      );
      if (given.at(-1) !== null) setChanged(true);
      return null;
    };
    renderToStaticMarkup(createElement(Probe));
    expect(given.some((show) => show !== null)).toBe(true);
    expect(given.at(-1)).toBeNull();
  });

  it("PHO-3: is what the slideshow starts with, unless a photo was hidden or added since", () => {
    // Backwards, so it can't be mistaken for the new one by date, which starts with "a".
    const show: Slideshow = {
      ...startSlideshow({ photos: PHOTOS, order: "date", random: Math.random }),
      current: "f",
      queue: ["e", "d", "c", "b", "a"],
    };
    expect(firstShown(PHOTOS, show)).toBe("f");
    expect(firstShown(PHOTOS.slice(0, 5), show)).toBe("a");
  });
});
