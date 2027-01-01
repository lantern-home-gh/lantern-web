// client.test.ts: the S3 client against a fake that checks every signature: each call, what counts as missing, the
// failures told apart, and the limits that keep a silent service from tying Lantern up.

import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createS3Client, MAX_OBJECT_BYTES, type S3Limits } from "./client";
import { S3Error } from "./failure";
import { serveFakeS3, type FakeFailure, type FakeS3 } from "./test-support";

const KEY = "home/photos/a b+é'(1).webp";
const TEXT = new TextEncoder().encode("0123456789");
const TEXT_MD5 = "781e5e245d69b566979b86e28d23f2c7";

let fake: FakeS3;
beforeEach(async () => {
  fake = await serveFakeS3();
});
afterEach(() => fake.close());

/**
 * A client for the fake that doesn't wait between tries.
 *
 * @param limits - Other limits.
 * @returns The client.
 */
const clientWith = (limits: Partial<S3Limits> = {}) =>
  createS3Client(fake.settings, { limits: { retryMs: 1, pauseMs: 0, ...limits } });

/**
 * A client whose service gives every call the same answer.
 *
 * @param body - The answer's body.
 * @param headers - Its headers.
 * @returns The client.
 */
const answeredWith = (body: string | null, headers: Record<string, string>) =>
  createS3Client(fake.settings, { fetch: () => Promise.resolve(new Response(body, { headers })) });

/**
 * What a call failed with.
 *
 * @param call - The call.
 * @returns The error.
 */
async function errorOf(call: Promise<unknown>): Promise<S3Error> {
  const error = await call.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof S3Error)) throw new Error(`Not an S3Error: ${String(error)}`);
  return error;
}

describe("objects", () => {
  it("writes, sizes, reads, and deletes one whose key needs encoding", async () => {
    const client = clientWith();
    expect(await client.put(KEY, TEXT, "image/webp")).toBe(true);
    expect(fake.objects.get(KEY)).toMatchObject({ bytes: TEXT, contentType: "image/webp" });
    expect(await client.head(KEY)).toEqual({ size: 10, md5: TEXT_MD5 });
    expect(await client.get(KEY)).toEqual({ status: 200, size: 10, bytes: Buffer.from(TEXT) });
    await client.remove(KEY);
    expect(fake.objects.size).toBe(0);
    // Again: one that isn't there is no failure.
    await client.remove(KEY);
    expect(fake.requests.every(({ headers }) => headers["accept-encoding"] === "identity")).toBe(
      true,
    );
  });

  it("reads each form of range, and says when one is past the end", async () => {
    const client = clientWith();
    await client.put(KEY, TEXT, "image/webp");
    const ranges = [
      [{ start: 2, end: 4 }, 2, 4],
      [{ start: 7, end: 99 }, 7, 9],
      [{ start: 8, end: null }, 8, 9],
      [{ last: 3 }, 7, 9],
      [{ last: 99 }, 0, 9],
    ] as const;
    for (const [range, start, end] of ranges) {
      const bytes = Buffer.from(TEXT.slice(start, end + 1));
      expect(await client.get(KEY, { range })).toEqual({
        status: 206,
        start,
        end,
        size: 10,
        bytes,
      });
    }
    const past = await client.get(KEY, { range: { start: 10, end: null } });
    expect(past).toEqual({ status: 416, size: 10 });
  });

  it("refuses another range than the one asked for", async () => {
    const client = createS3Client(fake.settings, {
      fetch: () =>
        Promise.resolve(
          new Response("01", { status: 206, headers: { "content-range": "bytes 0-1/10" } }),
        ),
    });
    const error = await errorOf(client.get(KEY, { range: { start: 1, end: 2 } }));
    expect(error.code).toBe("s3_bad_response");
  });

  it("refuses an answer shorter than it said, or larger than any object", async () => {
    const answers = (size: number, declared: number) =>
      createS3Client(fake.settings, {
        fetch: () =>
          Promise.resolve(
            new Response(new Uint8Array(size), {
              headers: { "content-length": String(declared) },
            }),
          ),
      });
    expect((await errorOf(answers(4, 10).get(KEY))).message).toContain(
      "(the answer was cut short)",
    );
    const size = MAX_OBJECT_BYTES + 1;
    expect((await errorOf(answers(size, size).get(KEY))).code).toBe("s3_bad_response");
  });

  it("takes an object as written or read only when the ETag is its own", async () => {
    const other = { etag: `"${"0".repeat(32)}"` };
    for (const call of [
      () => answeredWith(null, other).put(KEY, TEXT, "image/webp"),
      () => answeredWith("0123456789", other).get(KEY),
      () => answeredWith(null, {}).put(KEY, TEXT, "image/webp"),
      () => answeredWith(null, { "content-length": "10" }).head(KEY),
    ]) {
      expect((await errorOf(call())).code).toBe("s3_bad_response");
    }
    // An ETag that isn't an MD5: encrypted by KMS, or uploaded in parts by another program when photos were put back.
    for (const headers of [
      { ...other, "x-amz-server-side-encryption": "aws:kms" },
      { etag: `"${"0".repeat(32)}-2"` },
    ]) {
      expect(await answeredWith(null, headers).put(KEY, TEXT, "image/webp")).toBe(true);
      expect(await answeredWith("0123456789", headers).get(KEY)).toMatchObject({ size: 10 });
      const sized = answeredWith(null, { ...headers, "content-length": "10" });
      expect(await sized.head(KEY)).toEqual({ size: 10, md5: null });
    }
  });

  it("leaves an object that's there when told to, and replaces it otherwise", async () => {
    const client = clientWith();
    const other = new Uint8Array([1]);
    expect(await client.put(KEY, TEXT, "text/plain", { ifAbsent: true })).toBe(true);
    expect(await client.put(KEY, other, "text/plain", { ifAbsent: true })).toBe(false);
    expect(fake.objects.get(KEY)?.bytes).toEqual(TEXT);
    expect(await client.put(KEY, other, "text/plain")).toBe(true);
    expect(fake.objects.get(KEY)?.bytes).toEqual(other);
  });

  it("copies inside the service, its type with it", async () => {
    const client = clientWith();
    await client.put(KEY, TEXT, "image/webp");
    expect(await client.copy(KEY, `deleted/${KEY}`)).toBe(true);
    expect(fake.objects.get(`deleted/${KEY}`)).toMatchObject({
      bytes: TEXT,
      contentType: "image/webp",
    });
    expect(fake.objects.has(KEY)).toBe(true);
    // Nothing was read back to be sent again.
    expect(fake.requests.map(({ method }) => method)).toEqual(["PUT", "PUT"]);
    expect(await client.copy("home/none", "deleted/home/none")).toBe(false);
  });

  it("takes a copy's 200 that holds an error for the failure it is", async () => {
    await clientWith().put(KEY, TEXT, "image/webp");
    fake.failures.push({ status: 200, code: "InternalError" });
    const error = await errorOf(clientWith().copy(KEY, "deleted/x"));
    expect(error.code).toBe("s3_unreachable");
  });

  it("lists every object under a prefix over several pages", async () => {
    const client = clientWith();
    const keys = ["home/a&b", "home/c", "home/d", "home/e", "home/f"];
    for (const key of [...keys, "other/g"]) await client.put(key, TEXT, "text/plain");
    fake.pageSize = 2;
    const pages: string[][] = [];
    let next: string | null | undefined;
    do {
      const page = await client.list("home/", next ?? undefined);
      pages.push(page.entries.map(({ key }) => key));
      next = page.next;
    } while (next !== null);
    expect(pages).toEqual([keys.slice(0, 2), keys.slice(2, 4), keys.slice(4)]);
  });

  it.each(["", "/a", "a//b", "a/../b", "./a", "a/", "é".repeat(513), "a/\ud800"])(
    "sends nothing for the key %j, which an address would change",
    async (key) => {
      await expect(clientWith().get(key)).rejects.toThrow(RangeError);
      await expect(clientWith().copy(key, KEY)).rejects.toThrow(RangeError);
      expect(fake.requests).toEqual([]);
    },
  );

  it("sends nothing that's too large to be read back", async () => {
    const bytes = new Uint8Array(MAX_OBJECT_BYTES + 1);
    await expect(clientWith().put(KEY, bytes, "image/webp")).rejects.toThrow(RangeError);
    expect(fake.requests).toEqual([]);
  });
});

describe("what's missing", () => {
  it("is only what the service says isn't there", async () => {
    const client = clientWith();
    expect(await client.get(KEY)).toBeNull();
    expect(await client.head(KEY)).toBeNull();
  });

  it("is never a bucket that's gone, or a 404 from something else", async () => {
    const gone = createS3Client({ ...fake.settings, bucket: "another" });
    for (const call of [
      () => gone.get(KEY),
      () => gone.head(KEY),
      () => gone.copy(KEY, "deleted/x"),
      () => gone.remove(KEY),
      () => gone.list("home/"),
    ]) {
      expect((await errorOf(call())).code).toBe("s3_no_bucket");
    }
  });

  // A login page, a router's notice, or a wrong address answering in the bucket's place.
  it.each([200, 202, 401, 403, 404, 412, 416])(
    "is never what a web page with the status %d says, and nor is anything else",
    async (status) => {
      const client = clientWith();
      await client.put(KEY, TEXT, "image/webp");
      for (const call of [
        () => client.put(KEY, TEXT, "image/webp"),
        () => client.put(KEY, TEXT, "image/webp", { ifAbsent: true }),
        () => client.get(KEY),
        () => client.get(KEY, { range: { start: 1, end: 2 } }),
        () => client.head(KEY),
        () => client.copy(KEY, "deleted/x"),
        () => client.remove(KEY),
        () => client.list("home/"),
      ]) {
        // Twice, for the GET after a HEAD.
        fake.failures.splice(0, 2, { status }, { status });
        expect((await errorOf(call())).code).toBe("s3_bad_response");
      }
    },
  );
});

describe("failures", () => {
  it.each<[FakeFailure, string, string]>([
    [{ status: 403, code: "AccessDenied" }, "s3_unauthorized", "(403 AccessDenied)"],
    [
      { status: 403, code: "RequestTimeTooSkewed" },
      "s3_unauthorized",
      "the server's clock is right",
    ],
    [{ status: 401, code: "Unauthorized" }, "s3_unauthorized", "(401 Unauthorized)"],
    [{ status: 400, code: "AuthorizationHeaderMalformed" }, "s3_wrong_region", "APP_S3_REGION"],
    [{ status: 500, code: "InternalError" }, "s3_unreachable", "(500 InternalError)"],
    [{ status: 429, code: "TooManyRequests" }, "s3_unreachable", "(429 TooManyRequests)"],
    // Cloudflare's own, when it can't reach R2.
    [{ status: 522 }, "s3_unreachable", "(522)"],
    [{ status: 501, code: "NotImplemented" }, "s3_bad_response", "(501 NotImplemented)"],
    // Not followed: the signature is for this address alone.
    [{ status: 302 }, "s3_bad_response", "(302)"],
    ["half", "s3_unreachable", ""],
    ["drop", "s3_unreachable", ""],
  ])("tells %j apart, and never repeats the key", async (failure, code, words) => {
    await clientWith().put(KEY, TEXT, "image/webp");
    // More than the two tries, since Bun makes one of its own when a kept connection is dropped.
    fake.failures.push(failure, failure, failure, failure);
    const error = await errorOf(clientWith().get(KEY));
    expect(error.code).toBe(code);
    expect(error.message).toContain(words);
    const told = `${error.message} ${String(error.stack)} ${JSON.stringify(error)} ${String(error.cause)}`;
    expect(told).not.toMatch(/fake-id|fake\/secret|Signature=|AWS4/);
  });

  it.each([
    [{ status: 400, code: "AuthorizationHeaderMalformed" }, "s3_wrong_region"],
    [{ status: 403, code: "RequestTimeTooSkewed" }, "s3_unauthorized"],
  ])("says what a HEAD failed with, whose answer has no body: %j", async (failure, code) => {
    fake.failures.push(failure, failure);
    expect((await errorOf(clientWith().head(KEY))).code).toBe(code);
  });

  it("says a wrong secret was refused", async () => {
    const client = createS3Client({ ...fake.settings, secretAccessKey: "wrong-secret" });
    const error = await errorOf(client.list(""));
    expect(error.code).toBe("s3_unauthorized");
    expect(error.message).not.toContain("wrong-secret");
  });

  it("names a refused connection", async () => {
    await fake.close();
    const error = await errorOf(clientWith().get(KEY));
    expect(error.code).toBe("s3_unreachable");
    // Node's name for it, and Bun's.
    expect(error.message).toMatch(/\((?:ECONNREFUSED|ConnectionRefused)\)$/);
  });

  it.each<FakeFailure>(["drop", "half", { status: 503, code: "SlowDown" }, { status: 520 }])(
    "asks once more after %j",
    async (failure) => {
      const client = clientWith();
      await client.put(KEY, TEXT, "image/webp");
      fake.failures.push(failure);
      expect(await client.get(KEY)).toMatchObject({ status: 200, bytes: Buffer.from(TEXT) });
      expect(fake.requests).toHaveLength(3);
    },
  );
});

describe("limits", () => {
  it("gives up on a silent service, and fails the next calls at once for a while", async () => {
    const client = clientWith({ answerMs: 250, pauseMs: 500 });
    fake.failures.push("silence");
    expect((await errorOf(client.get(KEY))).message).toContain("(no answer in time)");
    // Once, since a second try would double the wait.
    expect(fake.requests).toHaveLength(1);
    expect((await errorOf(client.get(KEY))).code).toBe("s3_unreachable");
    expect(fake.requests).toHaveLength(1);
    await sleep(550);
    expect(await client.get(KEY)).toBeNull();
  });

  it("ends a call when its browser leaves, with the browser's reason and no pause", async () => {
    const client = clientWith({ pauseMs: 60_000 });
    fake.failures.push("silence");
    const browser = new AbortController();
    const call = client.get(KEY, { signal: browser.signal });
    setTimeout(() => {
      browser.abort(new Error("left"));
    }, 50);
    await expect(call).rejects.toThrow("left");
    expect(await client.get(KEY)).toBeNull();
  });

  it("gives up on an answer that stops halfway, and when its browser leaves then", async () => {
    const client = clientWith({ callMs: 200 });
    await client.put(KEY, TEXT, "image/webp");
    fake.failures.push("stall", "stall");
    expect((await errorOf(client.get(KEY))).message).toContain("(no answer in time)");
    await expect(client.get(KEY, { signal: AbortSignal.timeout(50) })).rejects.toThrow(
      expect.objectContaining({ name: "TimeoutError" }),
    );
  });

  it("doesn't take its own full queue for a silent service", async () => {
    const limits = { calls: 1, callMs: 100, pauseMs: 60_000 };
    const client = createS3Client(fake.settings, {
      limits,
      fetch: async (_, init) => {
        if (init?.method === "PUT") await sleep(150);
        return new Response("0123456789", { headers: { etag: TEXT_MD5 } });
      },
    });
    const upload = client.put(KEY, TEXT, "image/webp");
    // Its wait is over before the upload is, and the next one's isn't.
    await errorOf(client.get(KEY));
    expect(await client.get(KEY)).toMatchObject({ status: 200 });
    expect(await upload).toBe(true);
  });

  it("fails the calls that waited while the service went silent", async () => {
    const client = clientWith({ calls: 1, answerMs: 50, pauseMs: 60_000 });
    fake.failures.push("silence");
    const calls = [client.get(KEY), client.get(KEY)].map(errorOf);
    expect((await Promise.all(calls)).map(({ code }) => code)).toEqual(
      Array(2).fill("s3_unreachable"),
    );
    expect(fake.requests).toHaveLength(1);
  });

  it("makes only so many calls at once, and gives every place back", async () => {
    const client = clientWith({ calls: 2, answerMs: 150 });
    fake.failures.push("silence", "silence");
    const calls = [1, 2, 3, 4].map(() => client.get(KEY).catch(() => "failed"));
    await sleep(75);
    expect(fake.requests).toHaveLength(2);
    expect(await Promise.all(calls)).toEqual(["failed", "failed", null, null]);
  });
});
