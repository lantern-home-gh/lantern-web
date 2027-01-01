// listed.test.ts: what a listed photo means for its row, at the times that decide it, with no database.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import type { ImmichAsset } from "../integrations/immich/client";
import {
  canShow,
  changeIn,
  comesSoon,
  followed,
  hasNewPreview,
  isReplaced,
  newPhoto,
  type KnownPhoto,
} from "./listed";

const NOW = Temporal.Instant.from("2031-03-02T12:00:00Z");

/**
 * An asset as Immich lists it.
 *
 * @param minutes - How long ago Immich changed it; below zero for a clock ahead of Lantern's.
 * @param extra - Fields to change.
 * @returns The asset.
 */
function asset(minutes: number, extra: Partial<ImmichAsset> = {}): ImmichAsset {
  return {
    id: "asset",
    kind: "image",
    durationMs: null,
    takenAt: Temporal.Instant.from("2031-02-14T09:30:00Z"),
    caption: null,
    checksum: "sum",
    thumbhash: "hash",
    width: 4000,
    height: 3000,
    fileChangedAt: NOW.subtract({ hours: 48 }),
    updatedAt: NOW.subtract({ minutes }),
    ...extra,
  };
}

/**
 * A row that matches {@link asset}.
 *
 * @param extra - Columns to change.
 * @returns The row.
 */
function row(extra: Partial<KnownPhoto> = {}): KnownPhoto {
  return {
    id: "photo",
    sourceRef: "asset",
    storage: "immich",
    status: "ready",
    error: null,
    kind: "image",
    durationMs: null,
    width: 4000,
    height: 3000,
    displaySize: null,
    bytes: null,
    caption: null,
    takenAt: new Date("2031-02-14T09:30:00Z"),
    sourceChecksum: "sum",
    sourceThumbhash: "hash",
    hidden: false,
    albums: [],
    ...extra,
  };
}

const AS_IS = { back: false, oldPreview: false } as const;

describe("when a photo shows", () => {
  it("PHO-1: shows a still as soon as it has a preview, and a clip ten minutes after its last change", () => {
    expect(canShow(asset(0), NOW)).toBe(true);
    expect(canShow(asset(9_999, { thumbhash: null }), NOW)).toBe(false);
    expect(canShow(asset(9, { kind: "video" }), NOW)).toBe(false);
    expect(canShow(asset(10, { kind: "video" }), NOW)).toBe(true);
  });

  // A server whose clock is ahead would otherwise keep a clip away, and the sync coming back every minute, for good.
  it("PHO-1: counts a time ahead of its own as that long ago", () => {
    expect(comesSoon(asset(59), NOW)).toBe(true);
    expect(comesSoon(asset(60), NOW)).toBe(false);
    expect(comesSoon(asset(-600), NOW)).toBe(false);
    expect(canShow(asset(-600, { kind: "video" }), NOW)).toBe(true);
  });
});

describe("a replaced file", () => {
  it("PHO-2: is one with another checksum than the one kept, never one whose checksum wasn't kept", () => {
    expect(isReplaced(row(), asset(0))).toBe(false);
    expect(isReplaced(row({ sourceChecksum: "old" }), asset(0))).toBe(true);
    expect(isReplaced(row({ sourceChecksum: null }), asset(0))).toBe(false);
  });

  it("PHO-2: has its new preview once the hash changes, or a day on when it doesn't or wasn't known", () => {
    const old = row({ sourceChecksum: "old", sourceThumbhash: "old" });
    expect(hasNewPreview(old, asset(0), NOW)).toBe(true);
    expect(hasNewPreview(old, asset(0, { thumbhash: null }), NOW)).toBe(false);
    for (const sourceThumbhash of ["hash", null]) {
      const same = row({ sourceChecksum: "old", sourceThumbhash });
      expect(hasNewPreview(same, asset(24 * 60 - 1), NOW)).toBe(false);
      expect(hasNewPreview(same, asset(24 * 60), NOW)).toBe(true);
    }
  });
});

describe("a known photo's row", () => {
  it("PHO-1: changes nothing when Immich's photo hasn't changed, and matches the row a new photo gets", () => {
    const photo = row();
    expect(changeIn(photo, followed(photo, asset(0), AS_IS))).toBeNull();
    const made = newPhoto(asset(0));
    expect(row()).toMatchObject({
      storage: made.storage,
      width: made.width,
      height: made.height,
      takenAt: made.sortedAt,
      sourceChecksum: made.sourceChecksum,
      sourceThumbhash: made.sourceThumbhash,
    });
  });

  it("PHO-1: says whether a screen shows the change", () => {
    const photo = row();
    expect(changeIn(photo, followed(photo, asset(0, { caption: "Lake" }), AS_IS))).toBe("seen");
    expect(changeIn(photo, followed(photo, asset(0, { thumbhash: "new" }), AS_IS))).toBe("kept");
  });

  // The next sync has to see the change again, so the row can't say yet that it has the new file.
  it("PHO-2: keeps what it says of a replaced file until the new preview is there", () => {
    const photo = row({ sourceChecksum: "old" });
    const waiting = { back: false, oldPreview: true };
    const listed = asset(0, { caption: "Lake", width: 10, height: 10 });
    expect(followed(photo, listed, waiting)).toEqual({ ...photo, caption: "Lake" });
  });

  it("PHO-2: keeps a stored photo's own size, and is Immich's once its files are gone", () => {
    const stored = row({
      storage: "local",
      width: 1920,
      height: 1440,
      bytes: 9,
      displaySize: 1920,
    });
    expect(followed(stored, asset(0), AS_IS)).toEqual(stored);
    const live = row();
    expect(followed(stored, asset(0), { back: true, oldPreview: false })).toEqual(live);
    const failed = { ...stored, status: "failed", error: "corrupt" } as const;
    expect(followed(failed, asset(0), AS_IS)).toEqual(live);
    // Handed over to Immich, it has Immich's size, and what its row says of its files stays as long as they do.
    const files = { bytes: 9, displaySize: 1920 };
    expect(followed({ ...stored, storage: "immich" }, asset(0), AS_IS)).toEqual(row(files));
  });
});
