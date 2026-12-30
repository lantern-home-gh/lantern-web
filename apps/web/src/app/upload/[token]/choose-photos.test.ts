// choose-photos.test.ts: the upload page sends photos only, ten at a time.

import { describe, expect, it } from "vitest";
import { choosePhotos, PHOTOS_AT_A_TIME } from "./choose-photos";

const file = (name: string, type: string) => new File(["x"], name, { type });
const photos = (count: number) =>
  Array.from({ length: count }, (_, index) => file(`IMG_${String(index)}.jpg`, "image/jpeg"));

describe("choosePhotos", () => {
  it("PHO-8: takes ten photos, and holds back eleven", () => {
    expect(PHOTOS_AT_A_TIME).toBe(10);
    expect(choosePhotos(photos(10))).toMatchObject({ leftOut: 0, tooMany: false });
    const eleven = choosePhotos(photos(11));
    expect(eleven.tooMany).toBe(true);
    expect(eleven.photos).toHaveLength(11);
  });

  it("PHO-8: leaves out videos and other files, which don't count toward the ten", () => {
    const [first, ...rest] = photos(10);
    const chosen = choosePhotos([
      file("clip.mp4", "video/mp4"),
      ...(first === undefined ? [] : [first]),
      file("clip.mov", "video/quicktime"),
      file("letter.pdf", "application/pdf"),
      ...rest,
    ]);
    expect(chosen.photos.map(({ name }) => name)).toEqual(photos(10).map(({ name }) => name));
    expect(chosen).toMatchObject({ leftOut: 3, tooMany: false });
  });

  // A browser that doesn't know HEIC gives it no type, and leaving it out would turn away an iPhone's own photos.
  it("PHO-8: keeps a file whose type the browser doesn't know, for the server to judge", () => {
    expect(choosePhotos([file("IMG_1.HEIC", "")])).toMatchObject({ leftOut: 0 });
  });
});
