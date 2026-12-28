// store.int.test.ts: keeping a recipe's photo against a real database and data directory: a JPEG becomes two WebP
// renditions on disk and a `recipe` row; an SVG is refused before any decoding.

// A picture sharp refuses leaves nothing behind; and when the row can't be written, the files are removed.

import { readdir, stat } from "node:fs/promises";
import { mediaKey } from "@app/shared";
import sharp from "sharp";
import { afterAll, describe, expect, it, vi } from "vitest";
import { getDb, type Db } from "../db";
import { photoDirectory, resolvePhotoPath } from "../files/photos";
import { makeRenditions } from "../images/process";
import { sniffImage } from "../images/sniff";
import { PhotoStoreError, storeRecipePhoto } from "./store";

const db = getDb();
const TIMEOUT = 30_000;

afterAll(async () => {
  await db.$disconnect();
});

const jpeg = async () =>
  new Uint8Array(
    await sharp({ create: { width: 2400, height: 1600, channels: 3, background: "#d08040" } })
      .jpeg()
      .toBuffer(),
  );

/**
 * The folders in the photo directory.
 *
 * @returns Their names; none when the directory doesn't exist yet.
 */
const folders = () => readdir(photoDirectory()).catch(() => [] as string[]);

describe("storeRecipePhoto", () => {
  it(
    "MEAL-3: keeps a photo as two WebP renditions and a recipe row",
    async () => {
      const photo = await storeRecipePhoto(db, await jpeg(), {
        sourceRef: "https://kitchen.example.com/img/chicken.jpg",
      });
      expect(photo).toMatchObject({
        displayKey: mediaKey(photo.id, "display", "webp"),
        thumbKey: mediaKey(photo.id, "thumb", "webp"),
        width: 1600,
        height: 1067,
      });
      const row = await db.photo.findUniqueOrThrow({ where: { id: photo.id } });
      expect(row).toMatchObject({
        source: "recipe",
        sourceRef: "https://kitchen.example.com/img/chicken.jpg",
      });
      let onDisk = 0;
      for (const key of [photo.displayKey, photo.thumbKey]) {
        onDisk += (await stat(resolvePhotoPath(key))).size;
      }
      expect(onDisk).toBeGreaterThan(0);
      // Storage usage (PHO-6) counts what the row records, so it must be the files' size.
      expect(row.bytes).toBe(onDisk);
    },
    TIMEOUT,
  );

  // SECURITY: an SVG can carry script; it must be refused from its bytes, before any decoder sees it.
  it("refuses an SVG without decoding it", async () => {
    const render = vi.fn(makeRenditions);
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    expect(sniffImage(svg)).toBeNull();
    await expect(storeRecipePhoto(db, svg, { sourceRef: null, render })).rejects.toMatchObject({
      code: "not_image",
    });
    expect(render).not.toHaveBeenCalled();
  });

  it(
    "leaves nothing behind for a picture sharp refuses",
    async () => {
      const before = await folders();
      const rows = await db.photo.count();
      const truncated = (await jpeg()).subarray(0, 2000);
      const error: unknown = await storeRecipePhoto(db, truncated, {
        sourceRef: null,
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(PhotoStoreError);
      expect((error as PhotoStoreError).code).toBe("unreadable");
      expect(await folders()).toEqual(before);
      expect(await db.photo.count()).toBe(rows);
    },
    TIMEOUT,
  );

  it(
    "removes the files when the row can't be written",
    async () => {
      const before = await folders();
      // A database that refuses the row once the files are written.
      const refusing = {
        $transaction: () => Promise.reject(new Error("The row was refused.")),
      } as unknown as Db;
      await expect(storeRecipePhoto(refusing, await jpeg(), { sourceRef: null })).rejects.toThrow(
        "The row was refused.",
      );
      expect(await folders()).toEqual(before);
    },
    TIMEOUT,
  );
});
