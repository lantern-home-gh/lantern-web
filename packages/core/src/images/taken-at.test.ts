// taken-at.test.ts: a photo's taken-at time from EXIF blocks built byte by byte: with its offset, on the household's
// clock without one or with one out of range, the digitized time as a fallback, and nothing for placeholders or junk.

import { describe, expect, it } from "vitest";
import { takenAtFromExif } from "./taken-at";

/** The EXIF tags the reader looks at: DateTimeOriginal, DateTimeDigitized, and their offsets, all ASCII. */
const TAGS = {
  DateTimeOriginal: 0x9003,
  DateTimeDigitized: 0x9004,
  OffsetTimeOriginal: 0x9011,
  OffsetTimeDigitized: 0x9012,
} as const;

/**
 * An EXIF block as sharp gives it ("Exif\0\0", then a little-endian TIFF structure): IFD0 pointing to an Exif IFD
 * holding the given ASCII tags.
 *
 * @param tags - Tag values by name.
 * @returns The block.
 */
function exifBlock(tags: Partial<Record<keyof typeof TAGS, string>>): Uint8Array {
  const entries = Object.entries(tags)
    .map(([name, value]) => ({ tag: TAGS[name as keyof typeof TAGS], text: `${value}\0` }))
    .sort((a, b) => a.tag - b.tag);
  const exifIfd = 8 + 18;
  let data = exifIfd + 2 + entries.length * 12 + 4;
  const tiff = new Uint8Array(data + entries.reduce((sum, entry) => sum + entry.text.length, 0));
  const view = new DataView(tiff.buffer);
  tiff.set([0x49, 0x49], 0);
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true);
  // IFD0: one entry, the Exif IFD's offset.
  view.setUint16(8, 1, true);
  view.setUint16(10, 0x8769, true);
  view.setUint16(12, 4, true);
  view.setUint32(14, 1, true);
  view.setUint32(18, exifIfd, true);
  view.setUint32(22, 0, true);
  view.setUint16(exifIfd, entries.length, true);
  entries.forEach((entry, index) => {
    const at = exifIfd + 2 + index * 12;
    view.setUint16(at, entry.tag, true);
    view.setUint16(at + 2, 2, true);
    view.setUint32(at + 4, entry.text.length, true);
    view.setUint32(at + 8, data, true);
    tiff.set(
      Uint8Array.from(entry.text, (character) => character.charCodeAt(0)),
      data,
    );
    data += entry.text.length;
  });
  return Uint8Array.from([...Uint8Array.from("Exif\0\0", (c) => c.charCodeAt(0)), ...tiff]);
}

describe("takenAtFromExif", () => {
  it("reads the original time with the offset the camera recorded", () => {
    const exif = exifBlock({
      DateTimeOriginal: "2031:07:14 16:20:05",
      OffsetTimeOriginal: "+02:00",
    });
    expect(takenAtFromExif(exif, "America/New_York")?.toString()).toBe("2031-07-14T14:20:05Z");
  });

  it("reads a time without an offset on the household's clock", () => {
    const exif = exifBlock({ DateTimeOriginal: "2031:12:24 09:15:00" });
    expect(takenAtFromExif(exif, "Europe/London")?.toString()).toBe("2031-12-24T09:15:00Z");
    expect(takenAtFromExif(exif, "America/New_York")?.toString()).toBe("2031-12-24T14:15:00Z");
  });

  it("takes the earlier reading of a time in the hour the clocks go back", () => {
    // 01:30 happens twice in London on 26 October 2031: first at +01:00, then at +00:00.
    const exif = exifBlock({ DateTimeOriginal: "2031:10:26 01:30:00" });
    expect(takenAtFromExif(exif, "Europe/London")?.toString()).toBe("2031-10-26T00:30:00Z");
  });

  it("falls back to the digitized time, with its own offset", () => {
    const exif = exifBlock({
      DateTimeDigitized: "2030:01:02 03:04:05",
      OffsetTimeDigitized: "-05:30",
    });
    expect(takenAtFromExif(exif, "Europe/London")?.toString()).toBe("2030-01-02T08:34:05Z");
  });

  it("ignores an offset that isn't one", () => {
    const exif = exifBlock({
      DateTimeOriginal: "2031:07:14 16:20:05",
      OffsetTimeOriginal: "local",
    });
    expect(takenAtFromExif(exif, "UTC")?.toString()).toBe("2031-07-14T16:20:05Z");
  });

  // The bug this guards against (#1359): "+24:00" passed the old pattern, Temporal then threw, and the Immich sync
  // stopped on that photo at every run, so nothing after it ever arrived.
  it.each(["+24:00", "+12:60", "-99:00"])(
    "reads a time on the household's clock when its offset %s is out of range",
    (offset) => {
      const exif = exifBlock({
        DateTimeOriginal: "2031:07:14 16:20:05",
        OffsetTimeOriginal: offset,
      });
      expect(takenAtFromExif(exif, "Europe/London")?.toString()).toBe("2031-07-14T15:20:05Z");
    },
  );

  it("takes the widest offsets there are", () => {
    const exif = exifBlock({
      DateTimeOriginal: "2031:07:14 16:20:05",
      OffsetTimeOriginal: "+23:59",
    });
    expect(takenAtFromExif(exif, "UTC")?.toString()).toBe("2031-07-13T16:21:05Z");
  });

  it.each([
    ["no EXIF", undefined],
    ["a placeholder date", exifBlock({ DateTimeOriginal: "0000:00:00 00:00:00" })],
    ["no date at all", exifBlock({ OffsetTimeOriginal: "+02:00" })],
    ["garbage", Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8])],
  ])("has no time for %s", (_name, exif) => {
    expect(takenAtFromExif(exif, "Europe/London")).toBeNull();
  });
});
