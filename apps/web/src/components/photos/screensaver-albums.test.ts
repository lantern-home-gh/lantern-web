// screensaver-albums.test.ts: a display's screensaver albums as its form shows them, unlinked albums left out.

import { describe, expect, it } from "vitest";
import { MAX_ALBUMS, listedAlbumIds, toggledAlbumIds } from "./screensaver-albums";

const albums = [{ id: "recent" }, { id: "camping" }, { id: "gran" }];

describe("listedAlbumIds", () => {
  it("PHO-3: leaves out a chosen album since unlinked, so the form shows the library chosen (#1375)", () => {
    expect(listedAlbumIds(["unlinked"], albums)).toEqual([]);
    expect(listedAlbumIds(["gran", "unlinked", "recent"], albums)).toEqual(["gran", "recent"]);
  });

  it("PHO-3: keeps the stored choice while the albums haven't loaded", () => {
    expect(listedAlbumIds(["unlinked", "camping"], [])).toEqual(["unlinked", "camping"]);
  });
});

describe("toggledAlbumIds", () => {
  it("PHO-3: drops stale albums on any change, adding or taking off the album pressed", () => {
    expect(toggledAlbumIds(["unlinked", "gran"], albums, "camping", true)).toEqual([
      "gran",
      "camping",
    ]);
    expect(toggledAlbumIds(["unlinked", "gran"], albums, "gran", false)).toEqual([]);
    expect(toggledAlbumIds(["gran"], albums, "gran", true)).toEqual(["gran"]);
  });

  it("PHO-3: stale albums no longer count toward the limit", () => {
    const many = Array.from({ length: MAX_ALBUMS + 1 }, (_, index) => ({
      id: `a${String(index)}`,
    }));
    const stale = Array.from({ length: MAX_ALBUMS }, (_, index) => `gone${String(index)}`);
    expect(toggledAlbumIds(stale, many, "a0", true)).toEqual(["a0"]);
    const full = many.slice(0, MAX_ALBUMS).map((album) => album.id);
    expect(toggledAlbumIds(full, many, `a${String(MAX_ALBUMS)}`, true)).toEqual(full);
  });
});
