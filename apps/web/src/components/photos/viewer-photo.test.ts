// viewer-photo.test.ts: the photo viewer keeps its photo by id, across refetches that add or drop photos around it, and
// a display fetches the ones beside it.

import { describe, expect, it } from "vitest";
import { besideOpen, steppedPhotoId, viewerIndex } from "./viewer-photo";

const list = (...ids: string[]) => ids.map((id) => ({ id }));

describe("viewerIndex", () => {
  it("PHO-4: keeps the same photo when a refetch adds photos above it (#1375)", () => {
    const before = list("c", "d", "e");
    const after = list("a", "b", "c", "d", "e");
    expect(before[viewerIndex(before, "d") ?? -1]?.id).toBe("d");
    // An index kept from before would now point at "c"; the id still finds "d".
    expect(after[viewerIndex(after, "d") ?? -1]?.id).toBe("d");
  });

  it("PHO-4: keeps the same photo when another adult hides one before it", () => {
    expect(viewerIndex(list("a", "c", "d"), "d")).toBe(2);
    expect(viewerIndex(list("a", "d"), "d")).toBe(1);
  });

  it("PHO-4: closes once the open photo has left the list, and while nothing is open", () => {
    expect(viewerIndex(list("a", "b"), "d")).toBeNull();
    expect(viewerIndex(list("a", "b"), null)).toBeNull();
    expect(viewerIndex([], "a")).toBeNull();
  });
});

describe("steppedPhotoId", () => {
  it("PHO-4: moves to the photo before or after, from where the open one is now", () => {
    const photos = list("a", "b", "c");
    expect(steppedPhotoId(photos, "b", -1)).toBe("a");
    expect(steppedPhotoId(photos, "b", 1)).toBe("c");
    // A photo added above "b" since it opened is the one before it now.
    expect(steppedPhotoId(list("a", "new", "b", "c"), "b", -1)).toBe("new");
  });

  it("PHO-4: stops at either end, and has nowhere to go while closed or with the photo gone", () => {
    const photos = list("a", "b", "c");
    expect(steppedPhotoId(photos, "a", -1)).toBeNull();
    expect(steppedPhotoId(photos, "c", 1)).toBeNull();
    expect(steppedPhotoId(photos, null, 1)).toBeNull();
    expect(steppedPhotoId(photos, "gone", 1)).toBeNull();
  });
});

describe("besideOpen", () => {
  const photos = list("a", "b", "c").map((photo) => ({ ...photo, displayUrl: `/${photo.id}` }));

  it("PHO-4: is the next photo, then the one before", () => {
    expect(besideOpen(photos, "b")).toEqual(["/c", "/a"]);
  });

  it("PHO-4: is the one there is at either end, and nothing while closed or with the photo gone", () => {
    expect(besideOpen(photos, "a")).toEqual(["/b"]);
    expect(besideOpen(photos, "c")).toEqual(["/b"]);
    expect(besideOpen(photos.slice(0, 1), "a")).toEqual([]);
    expect(besideOpen(photos, null)).toEqual([]);
    expect(besideOpen(photos, "gone")).toEqual([]);
  });
});
