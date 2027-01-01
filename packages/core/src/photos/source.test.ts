// source.test.ts: a stored picture's file is opened only once its answer's body is read, and closed when the reader
// leaves; a range as it falls within a picture's size; and what is logged and reported while Immich stands in.

// Guards against files left open by answers nobody reads: a HEAD's, or one to a browser that has left. What the media
// route makes of a picture from Immich is in its own live.int.test.ts.

import { createReadStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { mediaKey } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../db";
import { NotFoundError } from "../errors";
import { removePhotoFiles, writePhotoFiles } from "../files/photos";
import { deriveKey, encryptSecret } from "../crypto";
import { fakeImmich } from "../integrations/immich/test-support";
import { recordServerError } from "../reports/outbox";
import { openPicture, rangeWithin, type PictureRequest } from "./source";

const { warn } = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock("../logger", () => ({ createLogger: () => ({ warn }) }));
vi.mock("../reports/outbox", () => ({ recordServerError: vi.fn(() => Promise.resolve(true)) }));

vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  return { ...fs, createReadStream: vi.fn(fs.createReadStream) };
});

const ID = "0190f3a0-1234-7abc-8def-0123456789ab";
const KEY = mediaKey(ID, "display", "webp");
// Larger than one read of a file (64 KB), so reading part of it leaves it open.
const BYTES = Uint8Array.from({ length: 300_000 }, (_, index) => index % 251);
const opened = vi.mocked(createReadStream);
/** A GET for all of a picture. */
const whole: PictureRequest = { range: null, head: false, signal: new AbortController().signal };

/**
 * Opens a picture whose row says its file is here, and that no server has it.
 *
 * @param key - The media key.
 * @returns The picture.
 */
function open(key: string) {
  const row = {
    storage: "local",
    source: "upload",
    sourceRef: null,
    sourceChecksum: null,
  } as const;
  // Only a picture Immich has needs the database, for the connection.
  return openPicture({} as Db, row, key);
}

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
    const picture = await open(KEY);
    for (const range of [null, { start: 0, end: null }]) {
      const { body } = await picture.answer({ ...whole, range });
      // As the route makes it, and as Next.js drops it.
      const response = new Response(body);
      await setTimeout(20);
      expect(opened).not.toHaveBeenCalled();
      await response.body?.cancel();
      expect(opened).not.toHaveBeenCalled();
    }
  });

  it("PHO-2: sends the whole file, and closes it when a reader leaves partway", async () => {
    const picture = await open(KEY);
    const sent = await picture.answer(whole);
    expect(sent).toMatchObject({
      status: 200,
      headers: { "Content-Type": "image/webp", "Content-Length": "300000" },
    });
    expect(new Uint8Array(await new Response(sent.body).arrayBuffer())).toEqual(BYTES);

    const { body } = await picture.answer(whole);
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
    const picture = await open(KEY);
    const part = await picture.answer({ ...whole, range: { last: 10 } });
    expect(part).toMatchObject({
      status: 206,
      headers: { "Content-Range": "bytes 299990-299999/300000", "Content-Length": "10" },
    });
    expect(new Uint8Array(await new Response(part.body).arrayBuffer())).toEqual(BYTES.slice(-10));
    expect(await picture.answer({ ...whole, range: { start: 300_000, end: null } })).toEqual({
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
    const { body } = await (await open(key)).answer(whole);
    await removePhotoFiles(gone);
    await expect(new Response(body).arrayBuffer()).rejects.toThrow();
    await expect(open(key)).rejects.toThrow(NotFoundError);
    await expect(open("../etc/passwd")).rejects.toThrow(NotFoundError);
  });
});

describe("openPicture, from Immich", () => {
  const secret = "0123456789abcdef0123456789abcdef";
  const row = {
    storage: "local",
    source: "immich",
    sourceRef: "beach",
    sourceChecksum: "sum-beach",
  } as const;
  const { state, fetch } = fakeImmich({ assets: [{ id: "beach", albumIds: [] }] });

  /**
   * Opens a synced photo whose file is gone.
   *
   * @param address - The Immich server's, one of its own for each test: a silent one is asked nothing for a while.
   * @returns The picture.
   */
  function openSynced(address: string) {
    const apiKeyEncrypted = encryptSecret(deriveKey(secret, "immich-api-key"), state.apiKey);
    const findUnique = () => Promise.resolve({ address, apiKeyEncrypted });
    const db = { immichServer: { findUnique } } as unknown as Db;
    const key = mediaKey("0190f3a0-1234-7abc-8def-0123456789ad", "display", "webp");
    return openPicture(db, row, key, { fetch, secret });
  }

  // Immich standing in would otherwise hide a data directory that loses files (#2056).
  it("PHO-1: reports a lost file once, however many photos lost theirs", async () => {
    for (let i = 0; i < 3; i += 1) await openSynced("http://lost.local");
    expect(recordServerError).toHaveBeenCalledTimes(1);
    expect(vi.mocked(recordServerError).mock.calls[0]?.[1]).toHaveProperty(
      "name",
      "MissingPhotoFiles",
    );
  });

  it("PHO-1: logs an outage once, and the next one again", async () => {
    warn.mockClear();
    const picture = await openSynced("http://down.local");
    for (let outage = 0; outage < 2; outage += 1) {
      state.fail = { path: "/assets", status: 503 };
      for (let i = 0; i < 3; i += 1) {
        await expect(picture.answer(whole)).rejects.toHaveProperty("code", "immich_unreachable");
      }
      state.fail = null;
      expect((await picture.answer(whole)).status).toBe(200);
    }
    expect(warn).toHaveBeenCalledTimes(2);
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
