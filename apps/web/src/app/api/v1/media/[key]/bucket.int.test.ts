// bucket.int.test.ts: GET /api/v1/media/:key for a photo in the storage bucket, against a fake one on 127.0.0.1: what
// each answer is, what never asks the bucket, and that an outage is never told as a missing photo.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, uuidv7, writePhotoFiles } from "@app/core";
import { mediaKey, nowInstant } from "@app/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { bucketEnv } from "../../../../../../../../packages/core/src/files/test-support";
import {
  serveFakeS3,
  type FakeS3,
} from "../../../../../../../../packages/core/src/integrations/s3/test-support";
import { call, seedHousehold, type Seed } from "../../members/test-support";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const db = getDb();
// Each byte its own offset, so a range's body shows which it holds.
const BYTES = Uint8Array.from({ length: 100 }, (_, index) => index);
let seed: Seed;
let fake: FakeS3;

/**
 * A photo whose row says it's in the bucket.
 *
 * @param there - Whether it is.
 * @param hidden - Whether someone hid it.
 * @returns Its display rendition's key.
 */
async function photo(there = true, hidden = false): Promise<string> {
  const id = uuidv7();
  const displayKey = mediaKey(id, "display", "webp");
  const thumbKey = mediaKey(id, "thumb", "webp");
  await db.photo.create({
    data: {
      id,
      displayKey,
      thumbKey,
      source: "recipe",
      storage: "bucket",
      uploaded: true,
      hidden,
    },
  });
  if (there) {
    const object = { bytes: BYTES, contentType: "image/webp", lastModified: nowInstant() };
    fake.objects.set(`home/photos/${id}/${displayKey}`, object);
  }
  return displayKey;
}

/**
 * Asks the route for a picture, as a child.
 *
 * @param key - The media key.
 * @param headers - Extra request headers.
 * @param method - GET, or HEAD.
 * @returns The answer.
 */
const ask = (key: string, headers: Record<string, string> = {}, method = "GET") =>
  call(GET, method, `/api/v1/media/${key}`, { principal: seed.child, params: { key }, headers });

beforeAll(async () => {
  seed = await seedHousehold();
});

beforeEach(async () => {
  fake = await serveFakeS3();
  for (const [name, value] of Object.entries(bucketEnv(fake.settings))) vi.stubEnv(name, value);
  return () => {
    vi.unstubAllEnvs();
    return fake.close();
  };
});

afterAll(async () => {
  await db.$disconnect();
});

describe("GET /api/v1/media/:key, from the bucket", () => {
  it("PHO-2: sends the picture, or the range asked for, and refuses one past its end", async () => {
    const key = await photo();
    const whole = await ask(key);
    expect(whole.status).toBe(200);
    expect(Object.fromEntries(whole.headers)).toMatchObject({
      "content-type": "image/webp",
      "cache-control": "private, max-age=31536000, immutable",
      etag: `"${key}"`,
      "x-content-type-options": "nosniff",
    });
    expect(new Uint8Array(await whole.arrayBuffer())).toEqual(BYTES);

    const part = await ask(key, { Range: "bytes=10-19", "If-Range": `"${key}"` });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 10-19/100");
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(BYTES.slice(10, 20));

    const past = await ask(key, { Range: "bytes=100-" });
    expect(past.status).toBe(416);
    expect(past.headers.get("cache-control")).toBe("no-store");
  });

  it("PHO-2: asks the bucket nothing for a current copy, a HEAD, or a photo that may not be sent", async () => {
    const key = await photo();
    expect((await ask(key, { "If-None-Match": `"${key}"` })).status).toBe(304);
    const head = await ask(key, {}, "HEAD");
    expect([head.status, head.headers.get("content-type")]).toEqual([200, "image/webp"]);
    expect((await ask(await photo(true, true))).status).toBe(404);
    expect(fake.requests).toEqual([]);
  });

  it("PHO-2: shows a photo put back in the data directory, and 404s only one that's in neither place", async () => {
    const key = await photo(false);
    expect((await ask(key)).status).toBe(404);
    await writePhotoFiles(key.split(".")[0] ?? "", [{ key, bytes: BYTES }]);
    const restored = await ask(key);
    expect(new Uint8Array(await restored.arrayBuffer())).toEqual(BYTES);
  });

  it("PHO-2: answers 502 while the bucket can't be got at or isn't set, in words for the family", async () => {
    const key = await photo();
    const refused = async () => {
      const answer = await ask(key);
      expect(answer.status).toBe(502);
      expect(answer.headers.get("cache-control")).toBe("no-store");
      const problem = (await answer.json()) as Record<string, string>;
      expect(problem.code).toBe("photos_unreachable");
      expect(problem.detail).not.toMatch(/APP_S3|key|bucket/i);
    };
    fake.failures.push({ status: 403, code: "AccessDenied" });
    await refused();
    // A bucket that's gone answers 404 as well, and says nothing about the photo.
    fake.failures.push({ status: 404, code: "NoSuchBucket" });
    await refused();
    await fake.close();
    await refused();
    vi.unstubAllEnvs();
    await refused();
  });
});
