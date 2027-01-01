// source.test.ts: a stored picture's file is opened only once its answer's body is read, and closed when the reader
// leaves; and a range as it falls within a picture's size.

// Guards against files left open by answers nobody reads: a HEAD's, or one to a browser that has left.

import { createReadStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { mediaKey } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError } from "../errors";
import { removePhotoFiles, writePhotoFiles } from "../files/photos";
import { openPicture, rangeWithin } from "./source";

vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  return { ...fs, createReadStream: vi.fn(fs.createReadStream) };
});

const ID = "0190f3a0-1234-7abc-8def-0123456789ab";
const KEY = mediaKey(ID, "display", "webp");
// Larger than one read of a file (64 KB), so reading part of it leaves it open.
const BYTES = Uint8Array.from({ length: 300_000 }, (_, index) => index % 251);
const opened = vi.mocked(createReadStream);

let dataDir = "";
const before = process.env.APP_DATA_DIR;

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), "lantern-source-"));
  process.env.APP_DATA_DIR = dataDir;
  await writePhotoFiles(ID, [{ key: KEY, bytes: BYTES }]);
});

beforeEach(() => {
  opened.mockClear();
});

afterAll(async () => {
  if (before === undefined) delete process.env.APP_DATA_DIR;
  else process.env.APP_DATA_DIR = before;
  await rm(dataDir, { recursive: true, force: true });
});

describe("openPicture", () => {
  it("PHO-2: opens no file for an answer whose body is never read, whole or in a range", async () => {
    const picture = await openPicture({ storage: "local" }, KEY);
    for (const range of [null, { start: 0, end: null }]) {
      const { body } = await picture.answer({ range });
      // As the route makes it, and as Next.js drops it.
      const response = new Response(body);
      await setTimeout(20);
      expect(opened).not.toHaveBeenCalled();
      await response.body?.cancel();
      expect(opened).not.toHaveBeenCalled();
    }
  });

  it("PHO-2: sends the whole file, and closes it when a reader leaves partway", async () => {
    const picture = await openPicture({ storage: "local" }, KEY);
    const whole = await picture.answer({ range: null });
    expect(whole).toMatchObject({
      status: 200,
      headers: { "Content-Type": "image/webp", "Content-Length": "300000" },
    });
    expect(new Uint8Array(await new Response(whole.body).arrayBuffer())).toEqual(BYTES);

    const { body } = await picture.answer({ range: null });
    if (!(body instanceof ReadableStream)) throw new Error("A stored file is streamed.");
    const partly = body.getReader();
    expect((await partly.read()).done).toBe(false);
    const file = opened.mock.results.at(-1)?.value as ReturnType<typeof createReadStream>;
    await partly.cancel();
    await vi.waitFor(() => {
      expect(file.closed).toBe(true);
    });
  });

  it("PHO-7: sends the range asked for, or says the picture's size for one past its end", async () => {
    const picture = await openPicture({ storage: "local" }, KEY);
    const part = await picture.answer({ range: { last: 10 } });
    expect(part).toMatchObject({
      status: 206,
      headers: { "Content-Range": "bytes 299990-299999/300000", "Content-Length": "10" },
    });
    expect(new Uint8Array(await new Response(part.body).arrayBuffer())).toEqual(BYTES.slice(-10));
    expect(await picture.answer({ range: { start: 300_000, end: null } })).toEqual({
      status: 416,
      headers: { "Content-Type": "image/webp", "Content-Range": "bytes */300000" },
      body: null,
    });
  });

  // A file deleted between the two must fail the download: an early end would leave a broken picture kept for a year.
  it("PHO-2: fails the body's reader for a file gone since, and refuses one that isn't there", async () => {
    const gone = "0190f3a0-1234-7abc-8def-0123456789ac";
    const key = mediaKey(gone, "thumb", "webp");
    await writePhotoFiles(gone, [{ key, bytes: BYTES }]);
    const { body } = await (await openPicture({ storage: "local" }, key)).answer({ range: null });
    await removePhotoFiles(gone);
    await expect(new Response(body).arrayBuffer()).rejects.toThrow();
    await expect(openPicture({ storage: "local" }, key)).rejects.toThrow(NotFoundError);
    await expect(openPicture({ storage: "local" }, "../etc/passwd")).rejects.toThrow(NotFoundError);
  });
});

describe("rangeWithin", () => {
  it("PHO-7: cuts a range to the end, and gives all of a short file for more last bytes than it has", () => {
    expect(rangeWithin({ start: 0, end: 9 }, 100)).toEqual({ start: 0, end: 9 });
    expect(rangeWithin({ start: 90, end: null }, 100)).toEqual({ start: 90, end: 99 });
    expect(rangeWithin({ start: 50, end: 500 }, 100)).toEqual({ start: 50, end: 99 });
    expect(rangeWithin({ start: 99, end: 99 }, 100)).toEqual({ start: 99, end: 99 });
    expect(rangeWithin({ last: 5 }, 100)).toEqual({ start: 95, end: 99 });
    expect(rangeWithin({ last: 500 }, 100)).toEqual({ start: 0, end: 99 });
  });

  it("PHO-7: refuses a range wholly past the end, and any of an empty file", () => {
    expect(rangeWithin({ start: 100, end: null }, 100)).toBe("unsatisfiable");
    expect(rangeWithin({ start: 200, end: 300 }, 100)).toBe("unsatisfiable");
    expect(rangeWithin({ last: 0 }, 100)).toBe("unsatisfiable");
    expect(rangeWithin({ last: 5 }, 0)).toBe("unsatisfiable");
    expect(rangeWithin({ start: 0, end: null }, 0)).toBe("unsatisfiable");
  });
});
