// client.ts: a small client for S3-compatible storage, such as Cloudflare R2: writing, reading, copying, removing, and
// listing the objects of one bucket (docs/integrations/s3.md).

// Objects are photos, 30 MB at most, so each is read and written whole. That leaves no half-read answer to close, and
// one cut short is found here rather than kept by a browser. A missing object is always told apart from a failure,
// since what reads "missing" goes on to answer a 404, skip a file in an export, or remove a row.

// The address is from the server's own environment, as the telemetry addresses are, and is often on a private network
// (MinIO, Garage), so these calls don't go through the SSRF guard. Redirects aren't followed.

import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { nowInstant, type Temporal } from "@app/shared";
import type { S3Settings } from "../../env";
import { Places } from "../../net/places";
import { BodyTooLargeError, readCappedBytes } from "../../net/read-body";
import { S3Error } from "./failure";
import { dateOf, readPage, type S3Page } from "./listing";
import { amzDate, authorizationFor, encodePath, encodeQuery, sha256Hex } from "./sign";

/** The largest object written or read: an upload is at most 25 MB, and Lantern's own renditions are far smaller. */
export const MAX_OBJECT_BYTES = 30 * 1024 * 1024;

/** The largest answer read besides an object: a page of 1,000 keys is under 1 MB. */
const MAX_XML_BYTES = 4 * 1024 * 1024;

/** The longest key S3 and R2 take, in bytes. */
const MAX_KEY_BYTES = 1024;

/**
 * Whether an answer is worth asking again after: the service is busy, or another write to the same key was under way
 * (409). Every 5xx counts, since Cloudflare has its own (520 to 530), but for 501: a service that hasn't got something
 * won't have it a second later.
 *
 * @param status - The answer's status.
 * @returns True when it is.
 */
function isBusy(status: number): boolean {
  return status === 409 || status === 429 || (status >= 500 && status !== 501);
}

/** How many calls at once, and how long each step may take, in milliseconds. */
export interface S3Limits {
  /** Calls at once in this process. Each may hold a photo in memory, and a hosted household's process is small. */
  readonly calls: number;
  /** The wait for an answer to begin, for calls that send and copy nothing. */
  readonly answerMs: number;
  /** The time a call may take in all, its wait for a place included. */
  readonly callMs: number;
  /** The same for a write, whose 25 MB may go over a home's slow uplink. */
  readonly putMs: number;
  /** The wait before asking a busy service again: R2 takes one write a second to a key. */
  readonly retryMs: number;
  /** How long after no answer the next calls fail at once, so a page of pictures doesn't wait out each one's limit. */
  readonly pauseMs: number;
}

const LIMITS: S3Limits = {
  calls: 8,
  answerMs: 10_000,
  callMs: 60_000,
  putMs: 120_000,
  retryMs: 1000,
  pauseMs: 10_000,
};

/** One byte range: from `start` to `end`, both included (null for the object's end), or the `last` bytes. */
export type S3Range =
  { readonly start: number; readonly end: number | null } | { readonly last: number };

/** An object as it was read. */
export type S3Read =
  /** All of it: no range was asked for, or the service ignored it. */
  | { readonly status: 200; readonly size: number; readonly bytes: Uint8Array }
  | {
      readonly status: 206;
      /** The first and last bytes read, and the whole object's size. */
      readonly start: number;
      readonly end: number;
      readonly size: number;
      readonly bytes: Uint8Array;
    }
  /** The range lies past the object's end. The size is null when the service didn't say. */
  | { readonly status: 416; readonly size: number | null };

/** A page of a listing, and when it was made. */
export interface S3Listing extends S3Page {
  /**
   * The time by the service's own clock, which dated the objects too. This server's may be wrong by up to a day before
   * Garage refuses it. Null when the answer doesn't say.
   */
  readonly at: Temporal.Instant | null;
}

/** What the service keeps about an object. */
export interface S3Head {
  readonly size: number;
  /** Its MD5 in hex; null when the service can't give it, since it encrypts with KMS or the object came in parts. */
  readonly md5: string | null;
}

/**
 * The calls to one bucket. Keys are whole: a caller puts the install's prefix in front. Every call can be made again
 * safely, and each is, once, after a dropped connection or a busy answer. All throw {@link S3Error}.
 */
export interface S3Client {
  /**
   * Writes an object, replacing any. The service checks it against its MD5 and SHA-256, and keeps nothing otherwise.
   * It counts as written only once the answer's ETag says so: a proxy's page can be a 200 too.
   *
   * With `ifAbsent` it's written only where nothing is. False doesn't prove another writer: a first try whose answer
   * was lost finds its own object on the second. And Garage ignores the condition and replaces the object. So a caller
   * that must be first reads the key before, and again after.
   *
   * @param key - The object's key.
   * @param bytes - All of it, {@link MAX_OBJECT_BYTES} at most.
   * @param contentType - Its type.
   * @param options - How it's written.
   * @param options.ifAbsent - Leaves an object that's already there.
   * @returns False when `ifAbsent` left one.
   */
  put(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    options?: { readonly ifAbsent?: boolean },
  ): Promise<boolean>;
  /**
   * Reads an object, or a range of it.
   *
   * @param key - The object's key.
   * @param options - What to read.
   * @param options.range - The range; all of the object without one.
   * @param options.signal - The browser's request, whose abort ends the call.
   * @returns The object, or null when there is none.
   * @throws The signal's own reason, once it aborts.
   */
  get(
    key: string,
    options?: { readonly range?: S3Range | null; readonly signal?: AbortSignal },
  ): Promise<S3Read | null>;
  /**
   * An object's size and MD5.
   *
   * @param key - The object's key.
   * @returns Them, or null when there is none.
   */
  head(key: string): Promise<S3Head | null>;
  /**
   * Copies an object inside the service, its type with it, replacing any at the new key.
   *
   * @param from - The object's key.
   * @param to - The copy's key.
   * @returns False when there's nothing to copy.
   */
  copy(from: string, to: string): Promise<boolean>;
  /**
   * Deletes an object at once. One that isn't there is no failure.
   *
   * @param key - The object's key.
   */
  remove(key: string): Promise<void>;
  /**
   * One page of the objects whose keys start with a prefix, in the keys' order.
   *
   * @param prefix - The prefix; empty for the whole bucket.
   * @param after - The `next` of the page before.
   * @returns The page. An answer that isn't a whole page is a failure, never an empty one.
   */
  list(prefix: string, after?: string): Promise<S3Listing>;
}

export interface S3Options {
  /** The fetch to use. */
  readonly fetch?: typeof fetch;
  /** Limits other than the usual ones, for tests. */
  readonly limits?: Partial<S3Limits>;
}

/** A call's parts besides the bucket and the key. */
interface S3Request {
  readonly method: "GET" | "HEAD" | "PUT" | "DELETE";
  readonly key?: string;
  readonly query?: Readonly<Record<string, string>>;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: Uint8Array;
  readonly signal?: AbortSignal | undefined;
  /** The wait for the answer to begin; the call's whole time by default. */
  readonly answerMs?: number;
  /** The time it may take in all. */
  readonly callMs?: number;
  /** The largest body read. */
  readonly maxBytes?: number;
}

/** An answer, read whole. */
interface Answer {
  readonly status: number;
  readonly headers: Headers;
  readonly bytes: Uint8Array;
}

/**
 * Makes the client for a bucket. A process keeps one, since its places and its pause are its own. Network calls: only
 * to the settings' endpoint.
 *
 * @param settings - The bucket and its key (`getS3Settings`).
 * @param options - The fetch and the limits.
 * @returns The client.
 */
export function createS3Client(settings: S3Settings, options: S3Options = {}): S3Client {
  const limits = { ...LIMITS, ...options.limits };
  const doFetch = options.fetch ?? fetch;
  const { origin, host } = new URL(settings.endpoint);
  const places = new Places(limits.calls);
  let pausedUntil = 0;

  /**
   * Refuses a call while the service was lately silent. By a monotonic clock, so a change to the server's time neither
   * stretches nor skips the pause.
   *
   * @throws S3Error `s3_unreachable` until the pause is over.
   */
  function checkPause(): void {
    if (performance.now() < pausedUntil) throw new S3Error("s3_unreachable");
  }

  /**
   * Sends a request once and reads its answer.
   *
   * @param request - The request.
   * @param signal - Ends it.
   * @param late - Aborts that signal, when the answer doesn't begin in time.
   * @returns The answer.
   */
  async function attempt(
    request: S3Request,
    signal: AbortSignal,
    late: () => void,
  ): Promise<Answer> {
    const path = `/${encodePath(settings.bucket)}${request.key === undefined ? "" : `/${encodePath(request.key)}`}`;
    const query = encodeQuery(request.query ?? {});
    const payloadHash = sha256Hex(request.body ?? "");
    // All of these are signed, so a proxy that drops one, such as a write's condition, gets a refusal and no write.
    const headers = {
      ...request.headers,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate(nowInstant()),
    };
    const authorization = authorizationFor(
      { method: request.method, path, query, headers: { ...headers, host }, payloadHash },
      settings,
    );
    const timer = request.answerMs === undefined ? undefined : setTimeout(late, request.answerMs);
    let response: Response;
    try {
      response = await doFetch(`${origin}${path}${query === "" ? "" : `?${query}`}`, {
        method: request.method,
        // Not signed, since proxies rewrite it. Bun asks for a compressed body otherwise, and a range of one would be
        // a range of something else.
        headers: { ...headers, authorization, "accept-encoding": "identity" },
        redirect: "manual",
        signal,
        ...(request.body === undefined ? {} : { body: request.body as Uint8Array<ArrayBuffer> }),
      });
    } finally {
      clearTimeout(timer);
    }
    const bytes = await readCappedBytes(response, request.maxBytes ?? MAX_XML_BYTES);
    const declared = response.headers.get("content-length");
    if (request.method !== "HEAD" && declared !== null && Number(declared) !== bytes.byteLength) {
      throw new S3Error("s3_unreachable", "the answer was cut short");
    }
    return { status: response.status, headers: response.headers, bytes };
  }

  /**
   * Makes a call: waits for a place, sends the request, and sends it once more after a dropped connection or a busy
   * answer.
   *
   * @param request - The request.
   * @returns The answer, whatever its status.
   * @throws S3Error when there is none; the caller's own reason when its signal aborts.
   */
  async function call(request: S3Request): Promise<Answer> {
    checkPause();
    const stop = new AbortController();
    const late = () => {
      stop.abort();
    };
    const timer = setTimeout(late, request.callMs ?? limits.callMs);
    const signal = AbortSignal.any([stop.signal, ...(request.signal ? [request.signal] : [])]);
    let release: () => void = () => undefined;
    let sent = false;
    try {
      release = await places.take(signal);
      // Again, since the service may have gone quiet during the wait.
      checkPause();
      sent = true;
      const answer = await twice(request, signal, late);
      pausedUntil = 0;
      return answer;
    } catch (error) {
      request.signal?.throwIfAborted();
      if (error instanceof BodyTooLargeError) throw new S3Error("s3_bad_response", "too large");
      // A call that never left Lantern's own queue says nothing about the service.
      if (sent) pausedUntil = performance.now() + limits.pauseMs;
      if (error instanceof S3Error) throw error;
      throw new S3Error("s3_unreachable", signal.aborted ? "no answer in time" : reasonOf(error));
    } finally {
      clearTimeout(timer);
      release();
    }
  }

  /**
   * Sends a request, and once more where that may help.
   *
   * @param request - The request.
   * @param signal - Ends it.
   * @param late - Aborts that signal.
   * @returns The answer.
   */
  async function twice(request: S3Request, signal: AbortSignal, late: () => void): Promise<Answer> {
    try {
      const answer = await attempt(request, signal, late);
      if (!isBusy(answer.status)) return answer;
      await sleep(limits.retryMs, undefined, { signal });
    } catch (error) {
      // The service may have closed a connection kept open from an earlier call, which a new one mends. A call that
      // ran out of time isn't made again: that would double the wait.
      if (signal.aborted || error instanceof BodyTooLargeError) throw error;
    }
    return attempt(request, signal, late);
  }

  /**
   * Makes a call about one object.
   *
   * @param key - Its key.
   * @param done - The one status that means it was done: a proxy's page may come with any other 2xx.
   * @param request - The rest of the request.
   * @returns The answer when it was done, or null when the service says there's no such object.
   * @throws S3Error for any other answer.
   */
  async function callFor(
    key: string,
    done: number,
    request: Omit<S3Request, "key">,
  ): Promise<Answer | null> {
    assertKey(key);
    const answer = await call({ ...request, key });
    if (answer.status === done) return answer;
    // The code, not the status: a bucket that's gone, a wrong address, and a proxy answer 404 as well.
    if (answer.status === 404 && codeIn(answer) === "NoSuchKey") return null;
    throw failureOf(answer);
  }

  const reading = { answerMs: limits.answerMs };

  const client: S3Client = {
    put: async (key, bytes, contentType, { ifAbsent = false } = {}) => {
      assertKey(key);
      if (bytes.byteLength > MAX_OBJECT_BYTES) throw new RangeError("The object is too large.");
      const answer = await call({
        method: "PUT",
        key,
        headers: {
          "content-type": contentType,
          // R2's documentation names this check for a write, and its plain SHA-256 header only for multipart ones.
          "content-md5": md5(bytes).toString("base64"),
          ...(ifAbsent ? { "if-none-match": "*" } : {}),
        },
        body: bytes,
        callMs: limits.putMs,
      });
      if (answer.status === 200) {
        assertBytes(answer, bytes);
        return true;
      }
      if (ifAbsent && answer.status === 412 && codeIn(answer) === "PreconditionFailed") {
        return false;
      }
      throw failureOf(answer);
    },

    get: async (key, { range = null, signal } = {}) => {
      assertKey(key);
      const answer = await call({
        ...reading,
        method: "GET",
        key,
        headers: range === null ? {} : { range: rangeHeader(range) },
        signal,
        maxBytes: MAX_OBJECT_BYTES,
      });
      const { status, bytes } = answer;
      if (status === 200) {
        assertBytes(answer, bytes);
        return { status, size: bytes.byteLength, bytes };
      }
      if (status === 206 && range !== null) return partOf(answer, range);
      if (status === 416 && range !== null && codeIn(answer) === "InvalidRange") {
        const size = /^bytes \*\/(\d+)$/.exec(answer.headers.get("content-range") ?? "")?.[1];
        return { status, size: size === undefined ? null : Number(size) };
      }
      if (status === 404 && codeIn(answer) === "NoSuchKey") return null;
      throw failureOf(answer);
    },

    head: async (key) => {
      assertKey(key);
      const answer = await call({ ...reading, method: "HEAD", key });
      if (answer.status !== 200 && !isBusy(answer.status)) {
        // A HEAD's answer has no body, so it can't say whether the object is missing or the bucket is, or that the
        // region is wrong. A GET can.
        const read = await client.get(key);
        return read?.status === 200
          ? { size: read.size, md5: md5(read.bytes).toString("hex") }
          : null;
      }
      const size = answer.headers.get("content-length") ?? "";
      if (answer.status !== 200 || !/^\d+$/.test(size)) throw failureOf(answer);
      return { size: Number(size), md5: md5In(answer) };
    },

    copy: async (from, to) => {
      assertKey(from);
      const answer = await callFor(to, 200, {
        method: "PUT",
        headers: { "x-amz-copy-source": encodePath(`${settings.bucket}/${from}`) },
      });
      if (answer === null) return false;
      // A copy's 200 goes out before the copy is done, and its body may still tell of a failure.
      if (!new TextDecoder().decode(answer.bytes).includes("</CopyObjectResult>")) {
        throw failureOf(answer);
      }
      return true;
    },

    remove: async (key) => {
      await callFor(key, 204, { ...reading, method: "DELETE" });
    },

    list: async (prefix, after) => {
      const answer = await call({
        ...reading,
        method: "GET",
        query: {
          "list-type": "2",
          prefix,
          ...(after === undefined ? {} : { "continuation-token": after }),
        },
      });
      if (answer.status !== 200) throw failureOf(answer);
      const page = readPage(new TextDecoder().decode(answer.bytes), prefix, after);
      if (page === null) throw failureOf(answer);
      return { ...page, at: dateOf(answer.headers.get("date")) };
    },
  };
  return client;
}

/**
 * Refuses a key the address can't carry as it is. Lantern makes its keys from its own ids, so this finds a bug.
 *
 * @param key - The key.
 * @throws RangeError for an empty or too long key, one that isn't whole Unicode, or one with an empty, `.`, or `..`
 *   part, which a URL drops: the request would name another object, even one outside the install's prefix.
 */
function assertKey(key: string): void {
  const parts = key.split("/");
  if (
    parts.some((part) => part === "" || part === "." || part === "..") ||
    Buffer.byteLength(key) > MAX_KEY_BYTES ||
    !key.isWellFormed()
  ) {
    throw new RangeError("Not an object's key.");
  }
}

/**
 * An object's MD5.
 *
 * @param bytes - The object.
 * @returns The 16 bytes.
 */
function md5(bytes: Uint8Array): Buffer {
  return createHash("md5").update(bytes).digest();
}

/**
 * The MD5 an answer about an object gives as its ETag. Every service sends one, so this also tells an object from a
 * page some proxy answered with.
 *
 * @param answer - The answer.
 * @returns The MD5 in hex; null where the ETag is an object's but not its MD5: one encrypted with KMS or a customer's
 *   key, or written in parts by another program.
 * @throws S3Error `s3_bad_response` for an answer without an object's ETag.
 */
function md5In(answer: Answer): string | null {
  const { headers } = answer;
  const etag = (headers.get("etag") ?? "").replace(/^W\//, "").replaceAll('"', "");
  const isEncrypted =
    headers.get("x-amz-server-side-encryption")?.startsWith("aws:kms") === true ||
    headers.has("x-amz-server-side-encryption-customer-algorithm");
  if (/^[\da-f]{32}-\d+$/i.test(etag) || (isEncrypted && etag !== "")) return null;
  if (/^[\da-f]{32}$/i.test(etag)) return etag.toLowerCase();
  throw new S3Error("s3_bad_response", "not an object");
}

/**
 * Checks that an answer is about these bytes, whether they were written or read.
 *
 * @param answer - The answer.
 * @param bytes - All of the object.
 * @throws S3Error `s3_bad_response` when it's about others, or not about an object.
 */
function assertBytes(answer: Answer, bytes: Uint8Array): void {
  const told = md5In(answer);
  if (told !== null && told !== md5(bytes).toString("hex")) {
    throw new S3Error("s3_bad_response", "another object");
  }
}

/**
 * A range as the header sent.
 *
 * @param range - The range.
 * @returns The header.
 */
function rangeHeader(range: S3Range): string {
  if ("last" in range) return `bytes=-${String(range.last)}`;
  return `bytes=${String(range.start)}-${range.end === null ? "" : String(range.end)}`;
}

/**
 * Reads the answer to a range, checked against what was asked for: a browser told it gets other bytes than it does
 * would join the wrong pieces.
 *
 * @param answer - A 206.
 * @param range - The range asked for.
 * @returns The part.
 * @throws S3Error `s3_bad_response` for another range.
 */
function partOf(answer: Answer, range: S3Range): S3Read {
  const described = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(answer.headers.get("content-range") ?? "");
  const [start = -1, end = -1, size = 0] = (described ?? []).slice(1).map(Number);
  const first = "last" in range ? Math.max(0, size - range.last) : range.start;
  const last = "last" in range ? size - 1 : Math.min(range.end ?? size - 1, size - 1);
  if (start !== first || end !== last || answer.bytes.byteLength !== end - start + 1) {
    throw new S3Error("s3_bad_response", "another range");
  }
  return { status: 206, start, end, size, bytes: answer.bytes };
}

/**
 * The error code an answer's XML names.
 *
 * @param answer - The answer.
 * @returns Such as `NoSuchKey`; null when it names none.
 */
function codeIn(answer: Answer): string | null {
  const text = new TextDecoder().decode(answer.bytes);
  // The whole document is the error, so a page that only quotes one names nothing.
  const error = /^\s*(?:<\?xml[^>]*>\s*)?<Error\b[^>]*>[^]*?<Code>([A-Za-z0-9]{1,64})<\/Code>/;
  return error.exec(text)?.[1] ?? null;
}

/**
 * The failure an answer tells of.
 *
 * @param answer - The answer.
 * @returns The error to throw, naming only the status and the code.
 */
function failureOf(answer: Answer): S3Error {
  const { status } = answer;
  const code = codeIn(answer);
  const detail = code === null ? String(status) : `${String(status)} ${code}`;
  if (code === "NoSuchBucket") return new S3Error("s3_no_bucket", detail);
  if (code === "AuthorizationHeaderMalformed" || code === "PermanentRedirect") {
    return new S3Error("s3_wrong_region", detail);
  }
  // Only with a code: a proxy's or a firewall's own 403 says nothing about the key.
  if ((status === 401 || status === 403) && code !== null) {
    return new S3Error("s3_unauthorized", detail);
  }
  // A copy that failed after its 200 was sent names the service's own trouble in the body.
  const busy = isBusy(status) || code === "InternalError" || code === "SlowDown";
  return new S3Error(busy ? "s3_unreachable" : "s3_bad_response", detail);
}

/**
 * What a failed connection is called, for an admin to look up: `ECONNREFUSED` or an unknown host reads very
 * differently from a bad certificate.
 *
 * @param error - What fetch threw. Its message isn't used: it can repeat a header, the signature included.
 * @returns The code of it or its cause; undefined when it has none.
 */
function reasonOf(error: unknown): string | undefined {
  const { code, cause } = error as { code?: unknown; cause?: { code?: unknown } | null };
  return [code, cause?.code].find(
    (name): name is string => typeof name === "string" && /^\w{3,64}$/.test(name),
  );
}
