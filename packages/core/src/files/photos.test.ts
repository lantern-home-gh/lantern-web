// photos.test.ts: photo files on disk: keys refuse anything but `<UUIDv7>.<rendition>.<format>` (so no key can climb
// out of the directory), writes land whole and private, and removal takes a photo's folder.

import { mkdtemp, readdir, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mediaKey, parseMediaKey } from "@app/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { photoDirectory, removePhotoFiles, resolvePhotoPath, writePhotoFiles } from "./photos";

const ID = "0190f3a0-1234-7abc-8def-0123456789ab";
let env: Record<string, string>;

beforeEach(async () => {
  env = { APP_DATA_DIR: await mkdtemp(path.join(tmpdir(), "lantern-photos-")) };
});

describe("media keys", () => {
  it("parses a photo's id, rendition, and format", () => {
    expect(parseMediaKey(mediaKey(ID, "thumb", "webp"))).toEqual({
      id: ID,
      rendition: "thumb",
      format: "webp",
    });
  });

  it.each([
    `../${ID}.thumb.webp`,
    `${ID}.thumb.webp/../../etc/passwd`,
    `${ID}/../../x.thumb.webp`,
    `${ID}.original.webp`,
    `${ID}.thumb.svg`,
    `${ID}.thumb.webp.partial`,
    `${ID.toUpperCase()}.thumb.webp`,
    "0190f3a0-1234-4abc-8def-0123456789ab.thumb.webp",
    "",
  ])("refuses %j", (key) => {
    expect(parseMediaKey(key)).toBeNull();
    expect(() => resolvePhotoPath(key, env)).toThrow();
  });

  it("resolves a key inside the photo directory, in the photo's own folder", () => {
    const key = mediaKey(ID, "display", "webp");
    expect(resolvePhotoPath(key, env)).toBe(path.join(photoDirectory(env), ID, key));
    expect(photoDirectory(env)).toBe(path.join(env.APP_DATA_DIR ?? "", "photos"));
  });
});

describe("writePhotoFiles", () => {
  it("writes each file whole, readable only by Lantern and its group, with nothing partial left", async () => {
    const display = mediaKey(ID, "display", "webp");
    const thumb = mediaKey(ID, "thumb", "webp");
    await writePhotoFiles(
      ID,
      [
        { key: display, bytes: Uint8Array.from([1, 2, 3]) },
        { key: thumb, bytes: Uint8Array.from([4]) },
      ],
      env,
    );
    const folder = path.dirname(resolvePhotoPath(display, env));
    expect((await readdir(folder)).sort()).toEqual([display, thumb].sort());
    expect([...(await readFile(resolvePhotoPath(display, env)))]).toEqual([1, 2, 3]);
    expect((await stat(resolvePhotoPath(display, env))).mode & 0o777).toBe(0o640);
    expect((await stat(folder)).mode & 0o777).toBe(0o750);
  });

  it("refuses a key that belongs to another photo, writing nothing", async () => {
    const other = mediaKey("0190f3a0-1234-7abc-8def-000000000000", "thumb", "webp");
    await expect(
      writePhotoFiles(ID, [{ key: other, bytes: new Uint8Array(1) }], env),
    ).rejects.toThrow();
    await expect(readdir(photoDirectory(env))).rejects.toThrow();
  });

  it("replaces a file left half-written by a crash", async () => {
    const key = mediaKey(ID, "thumb", "png");
    await writePhotoFiles(ID, [{ key, bytes: Uint8Array.from([9]) }], env);
    await writePhotoFiles(ID, [{ key, bytes: Uint8Array.from([7, 7]) }], env);
    expect([...(await readFile(resolvePhotoPath(key, env)))]).toEqual([7, 7]);
  });
});

describe("removePhotoFiles", () => {
  it("removes the photo's folder, and doesn't mind one that isn't there", async () => {
    const key = mediaKey(ID, "thumb", "webp");
    await writePhotoFiles(ID, [{ key, bytes: new Uint8Array(1) }], env);
    await removePhotoFiles(ID, env);
    await expect(stat(path.dirname(resolvePhotoPath(key, env)))).rejects.toThrow();
    await removePhotoFiles(ID, env);
  });
});
