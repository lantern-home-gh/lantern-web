// shims.test.ts: the demo's Node built-ins, each checked against Node's own: the same bytes for the same inputs, and
// the file system's operations as the server uses them.

import * as node from "node:crypto";
import { inflateSync, crc32 as nodeCrc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import * as shim from "./crypto";
import { createReadStream, existsSync } from "./fs";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "./fs-promises";
import { Readable } from "./stream";
import { crc32, deflateSync } from "./zlib";

describe("crypto", () => {
  it("hashes and HMACs as Node does", () => {
    for (const algorithm of ["sha256", "sha512"]) {
      expect(
        shim
          .createHash(algorithm)
          .update("lantern")
          .update(new Uint8Array([1, 2]))
          .digest("hex"),
      ).toBe(
        node
          .createHash(algorithm)
          .update("lantern")
          .update(new Uint8Array([1, 2]))
          .digest("hex"),
      );
      expect(shim.createHmac(algorithm, "key").update("message").digest("base64url")).toBe(
        node.createHmac(algorithm, "key").update("message").digest("base64url"),
      );
    }
  });

  it("derives HKDF keys as Node does", () => {
    const ours = Buffer.from(shim.hkdfSync("sha256", "secret", "salt", "media-ticket", 32));
    const nodes = Buffer.from(node.hkdfSync("sha256", "secret", "salt", "media-ticket", 32));
    expect(ours.equals(nodes)).toBe(true);
  });

  // The PIN hash and Better Auth's passwords go through scrypt; a different key would fail every check later.
  it("derives scrypt keys as Node does", async () => {
    const options = { N: 1024, r: 8, p: 1 };
    const ours = await new Promise<Buffer>((resolve, reject) => {
      shim.scrypt("1234", "salt", 32, options, (error, key) => {
        if (error === null) resolve(key);
        else reject(error);
      });
    });
    expect(ours.equals(node.scryptSync("1234", "salt", 32, options))).toBe(true);
  });

  it("compares in constant time, refusing different lengths", () => {
    expect(shim.timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(shim.timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(() => shim.timingSafeEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toThrow(
      RangeError,
    );
  });

  it("makes random bytes and numbers in range", () => {
    expect(shim.randomBytes(18)).toHaveLength(18);
    const draws = Array.from({ length: 200 }, () => shim.randomInt(0, 10_000));
    expect(draws.every((draw) => Number.isInteger(draw) && draw >= 0 && draw < 10_000)).toBe(true);
    expect(shim.randomInt(5)).toBeLessThan(5);
    expect(() => shim.createHash("md5")).toThrow("isn't in the demo");
  });
});

describe("zlib", () => {
  it("deflates in zlib's format and computes PNG's CRC-32", () => {
    const data = new TextEncoder().encode("IHDR and IDAT and IEND".repeat(20));
    expect(inflateSync(deflateSync(data)).equals(Buffer.from(data))).toBe(true);
    expect(crc32(data)).toBe(nodeCrc32(data));
    expect(crc32("IEND")).toBe(nodeCrc32("IEND"));
  });
});

describe("the in-memory file system", () => {
  // The photo pipeline's order: a folder, files written under temporary names, renamed into place, then read.
  it("writes, renames, lists, reads, and removes as the photo store does", async () => {
    await mkdir("/data/photos/p1", { recursive: true });
    await writeFile("/data/photos/p1/p1.thumb.png.tmp", new Uint8Array([137, 80, 78, 71]));
    await rename("/data/photos/p1/p1.thumb.png.tmp", "/data/photos/p1/p1.thumb.png");
    expect(await readdir("/data/photos")).toEqual(["p1"]);
    expect(await readdir("/data/photos/p1")).toEqual(["p1.thumb.png"]);
    expect((await stat("/data/photos/p1/p1.thumb.png")).size).toBe(4);
    expect(Buffer.from(await readFile("/data/photos/p1/p1.thumb.png"))).toEqual(
      Buffer.from([137, 80, 78, 71]),
    );
    await rm("/data/photos/p1", { recursive: true, force: true });
    expect(existsSync("/data/photos/p1/p1.thumb.png")).toBe(false);
    await expect(stat("/data/photos/p1")).rejects.toMatchObject({ code: "ENOENT" });
    await expect(rm("/data/photos/p1", { force: true })).resolves.toBeUndefined();
  });

  it("refuses a file whose folder doesn't exist, as Node does", async () => {
    await expect(writeFile("/nowhere/file", "x")).rejects.toMatchObject({ code: "ENOENT" });
  });

  // The media route's byte ranges: Readable.toWeb of a read stream, from start to end inclusive.
  it("streams a file's byte range as a web stream", async () => {
    await mkdir("/data/clip", { recursive: true });
    await writeFile("/data/clip/c.mp4", new Uint8Array([0, 1, 2, 3, 4, 5]));
    const stream = Readable.toWeb(createReadStream("/data/clip/c.mp4", { start: 1, end: 3 }));
    expect([...new Uint8Array(await new Response(stream).arrayBuffer())]).toEqual([1, 2, 3]);
  });
});
