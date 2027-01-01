// photos.test.ts: the library photo mapper: a still's addresses, a short video's clip and length beside its poster's,
// and none of either for a photo that failed to render.

import { describe, expect, it } from "vitest";
import { toPhoto } from "./photos";

const ID = "0190f3a0-0000-7000-8000-0000000000aa";

/**
 * An Immich photo row.
 *
 * @param extra - Fields that differ from a ready still.
 * @returns The row.
 */
const row = (
  extra: Partial<Parameters<typeof toPhoto>[0]> = {},
): Parameters<typeof toPhoto>[0] => ({
  id: ID,
  displayKey: `${ID}.display.webp`,
  thumbKey: `${ID}.thumb.webp`,
  kind: "image",
  durationMs: null,
  width: 1600,
  height: 900,
  displaySize: 1920,
  status: "ready",
  error: null,
  bytes: 1000,
  takenAt: null,
  sortedAt: new Date("2031-03-01T12:00:00Z"),
  caption: null,
  source: "immich",
  sourceRef: "asset-1",
  sourceChecksum: "sum",
  sourceThumbhash: "hash",
  storage: "local",
  linkId: null,
  moveAfter: null,
  uploaded: false,
  hidden: false,
  deletedAt: null,
  createdAt: new Date("2031-03-01T12:00:00Z"),
  updatedAt: new Date("2031-03-01T12:00:00Z"),
  ...extra,
});

describe("toPhoto", () => {
  it("PHO-7: gives a still no clip, and a video its clip and length beside its poster", () => {
    expect(toPhoto(row())).toMatchObject({
      kind: "image",
      clipUrl: null,
      durationMs: null,
      displayUrl: `/api/v1/media/${ID}.display.webp`,
    });
    expect(toPhoto(row({ kind: "video", durationMs: 12_000 }))).toMatchObject({
      kind: "video",
      clipUrl: `/api/v1/media/${ID}.clip.mp4`,
      durationMs: 12_000,
      displayUrl: `/api/v1/media/${ID}.display.webp`,
      thumbUrl: `/api/v1/media/${ID}.thumb.webp`,
    });
  });

  it("PHO-7: gives a video that failed to render no clip, as it gives no renditions", () => {
    expect(
      toPhoto(row({ kind: "video", durationMs: 5_000, status: "failed", error: "unsupported" })),
    ).toMatchObject({ kind: "video", clipUrl: null, displayUrl: null, durationMs: 5_000 });
  });
});
