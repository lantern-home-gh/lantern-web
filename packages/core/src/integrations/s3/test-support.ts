// test-support.ts: a fake S3 service for tests: one bucket in memory, served on 127.0.0.1, that checks every request's
// signature and can be told to fail.

// It answers as Cloudflare R2 does where services differ (docs/integrations/s3.md). The signature is worked out again
// from the request as it arrived, so a header or a path changed on the way is found.

import { createHash } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { nowInstant, type Temporal } from "@app/shared";
import type { S3Settings } from "../../env";
import { authorizationFor, sha256Hex } from "./sign";

/** An object the fake keeps. */
export interface FakeObject {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly lastModified: Temporal.Instant;
}

/** How the fake treats a request instead of answering it: a status with its code, or what becomes of the connection. */
export type FakeFailure =
  | { readonly status: number; readonly code?: string }
  /** Closes the connection before an answer, or halfway through an object; or goes silent at either point. */
  | "drop"
  | "half"
  | "silence"
  | "stall";

/** A request the fake received. */
export interface FakeRequest {
  readonly method: string;
  /** The path and query as sent. */
  readonly url: string;
  readonly headers: http.IncomingHttpHeaders;
}

/** A running fake. */
export interface FakeS3 {
  /** Settings that reach it: pass them to `createS3Client`. */
  readonly settings: S3Settings;
  /** The bucket, by key. A test may change it. */
  readonly objects: Map<string, FakeObject>;
  /** Every request so far, in order. */
  readonly requests: FakeRequest[];
  /** How many objects a page of a listing holds. */
  pageSize: number;
  /** Failures for the next requests, the first for the next one; null answers it. */
  readonly failures: (FakeFailure | null)[];
  /** Runs as each request arrives, before it changes anything: for what happens meanwhile, and for failures by key. */
  before: ((request: FakeRequest) => Promise<FakeFailure | null> | FakeFailure | null) | null;
  /** Whether it encrypts as AWS does with KMS, so that an ETag isn't the object's MD5. */
  encrypts: boolean;
  /** The `Date` its answers give; the real one while undefined, and none when null. */
  date: string | null | undefined;
  /** Stops the server, closing what's open. */
  close(): Promise<void>;
}

const KEY = { accessKeyId: "fake-id", secretAccessKey: "fake/secret+key", region: "auto" };
const BUCKET = "fake-bucket";

/**
 * Starts a fake on a free port, its bucket empty.
 *
 * @returns The fake.
 * Side effects: listens on a port until closed.
 */
export async function serveFakeS3(): Promise<FakeS3> {
  const objects = new Map<string, FakeObject>();
  const requests: FakeRequest[] = [];
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    const answer = async () => {
      const { method = "", url = "", headers } = request;
      requests.push({ method, url, headers });
      const failure =
        (await fake.before?.({ method, url, headers })) ?? fake.failures.shift() ?? null;
      if (failure === "silence") return;
      if (failure === "drop") {
        request.socket.destroy();
        return;
      }
      const told =
        failure === null || failure === "half" || failure === "stall"
          ? answerTo(fake, { method, url, headers }, Buffer.concat(chunks))
          : errorAnswer(failure.status, failure.code);
      const body = Buffer.from(told.body ?? "");
      // Node gives one itself unless told not to.
      if (fake.date === null) response.removeHeader("date");
      response.writeHead(told.status, {
        "content-length": String(body.byteLength),
        ...(typeof fake.date === "string" ? { date: fake.date } : {}),
        ...told.headers,
      });
      if (failure === "half") {
        response.write(body.subarray(0, body.byteLength / 2), () => request.socket.destroy());
      } else if (failure === "stall") response.write(body.subarray(0, body.byteLength / 2));
      else response.end(method === "HEAD" ? undefined : body);
    };
    request.on("end", () => {
      answer().catch((error: unknown) => response.destroy(error as Error));
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  const endpoint = `http://127.0.0.1:${String(port)}`;
  const fake: FakeS3 = {
    settings: { ...KEY, endpoint, bucket: BUCKET, prefix: "home/" },
    objects,
    requests,
    pageSize: 1000,
    failures: [],
    before: null,
    encrypts: false,
    date: undefined,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
  };
  return fake;
}

/** What the fake answers with. */
interface FakeAnswer {
  readonly status: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string | Uint8Array;
}

/**
 * An error as S3 words one, with the details a client must not pass on. Without a code it's a web page, with an ETag as
 * web servers write one and words that could be taken for S3's. A redirect leads back to the bucket.
 *
 * @param status - The status.
 * @param code - S3's code; an answer that isn't S3's without one.
 * @returns The answer.
 */
function errorAnswer(status: number, code?: string): FakeAnswer {
  if (code === undefined) {
    const headers = {
      etag: '"65a1b2c3-1f4"',
      ...(status >= 300 && status < 400 ? { location: `/${BUCKET}/elsewhere` } : {}),
    };
    return { status, headers, body: "<html><Error><Code>NoSuchKey</Code></Error></html>" };
  }
  const body = `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>No.</Message><AWSAccessKeyId>${KEY.accessKeyId}</AWSAccessKeyId></Error>`;
  return { status, headers: { "content-type": "application/xml" }, body };
}

/**
 * Whether a request is signed with the fake's key, as it arrived.
 *
 * @param request - The request.
 * @param body - Its body.
 * @returns True when the signature, the body's hash, and the signed headers hold.
 */
function isSigned(request: FakeRequest, body: Buffer): boolean {
  const { method, url, headers } = request;
  const authorization = headers.authorization ?? "";
  const names = /SignedHeaders=([^,]+)/.exec(authorization)?.[1]?.split(";") ?? [];
  const mustSign = Object.keys(headers).filter((name) =>
    /^(?:x-amz-|host$|content-md5$)/.test(name),
  );
  const payloadHash = sha256Hex(body);
  const [path = "", query = ""] = url.split("?");
  const signed = Object.fromEntries(names.map((name) => [name, String(headers[name])]));
  return (
    mustSign.every((name) => names.includes(name)) &&
    headers["x-amz-content-sha256"] === payloadHash &&
    authorization === authorizationFor({ method, path, query, headers: signed, payloadHash }, KEY)
  );
}

/**
 * Answers a request.
 *
 * @param fake - The fake.
 * @param request - The request.
 * @param body - Its body.
 * @returns The answer.
 */
function answerTo(fake: FakeS3, request: FakeRequest, body: Buffer): FakeAnswer {
  if (!isSigned(request, body)) return errorAnswer(403, "SignatureDoesNotMatch");
  const { method, headers } = request;
  const url = new URL(request.url, fake.settings.endpoint);
  const [, bucket = "", ...rest] = url.pathname.split("/").map(decodeURIComponent);
  const key = rest.join("/");
  if (bucket !== BUCKET) return errorAnswer(404, "NoSuchBucket");
  if (key === "") return listAnswer(fake, url.searchParams);
  const object = fake.objects.get(key);
  if (method === "DELETE") {
    fake.objects.delete(key);
    return { status: 204 };
  }
  if (method === "PUT") {
    // R2 refuses a write without its length.
    if (headers["content-length"] === undefined) return errorAnswer(411, "MissingContentLength");
    const from = headers["x-amz-copy-source"];
    if (typeof from === "string") {
      const source = fake.objects.get(decodeURIComponent(from).replace(`${BUCKET}/`, ""));
      if (source === undefined) return errorAnswer(404, "NoSuchKey");
      fake.objects.set(key, { ...source, lastModified: nowInstant() });
      return {
        status: 200,
        body: "<CopyObjectResult><ETag>&quot;e&quot;</ETag></CopyObjectResult>",
      };
    }
    if (headers["content-md5"] !== md5(body).toString("base64")) {
      return errorAnswer(400, "BadDigest");
    }
    if (headers["if-none-match"] === "*" && object !== undefined) {
      return errorAnswer(412, "PreconditionFailed");
    }
    const contentType = headers["content-type"] ?? "";
    fake.objects.set(key, { bytes: new Uint8Array(body), contentType, lastModified: nowInstant() });
    return { status: 200, headers: etagOf(fake, body) };
  }
  if (object === undefined) return errorAnswer(404, "NoSuchKey");
  const size = object.bytes.byteLength;
  const sent = { ...etagOf(fake, object.bytes), "content-type": object.contentType };
  const asked = /^bytes=(\d*)-(\d*)$/.exec(headers.range ?? "");
  if (asked === null) return { status: 200, headers: sent, body: object.bytes };
  const [, first = "", last = ""] = asked;
  const start = first === "" ? Math.max(0, size - Number(last)) : Number(first);
  const end = first === "" || last === "" ? size - 1 : Math.min(Number(last), size - 1);
  if (start >= size) {
    const refused = errorAnswer(416, "InvalidRange");
    return { ...refused, headers: { "content-range": `bytes */${String(size)}` } };
  }
  return {
    status: 206,
    headers: { ...sent, "content-range": `bytes ${String(start)}-${String(end)}/${String(size)}` },
    body: object.bytes.subarray(start, end + 1),
  };
}

/**
 * The headers that tell an object's ETag.
 *
 * @param fake - The fake.
 * @param bytes - The object.
 * @returns The headers.
 */
function etagOf(fake: FakeS3, bytes: Uint8Array): Record<string, string> {
  const etag = { etag: `"${md5(bytes).toString("hex")}"` };
  if (!fake.encrypts) return etag;
  return { etag: '"an-encrypted-one"', "x-amz-server-side-encryption": "aws:kms" };
}

/**
 * A page of the bucket's listing.
 *
 * @param fake - The fake.
 * @param query - The request's query.
 * @returns The answer.
 */
function listAnswer(fake: FakeS3, query: URLSearchParams): FakeAnswer {
  const prefix = query.get("prefix") ?? "";
  const after = query.get("continuation-token");
  const keys = [...fake.objects.keys()].filter((key) => key.startsWith(prefix)).sort();
  const from = after === null ? 0 : Number(after.replace("page ", ""));
  const until = from + fake.pageSize;
  const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  const contents = keys.slice(from, until).map((key) => {
    const object = fake.objects.get(key);
    return `<Contents><Key>${escape(key)}</Key><Size>${String(object?.bytes.byteLength)}</Size><LastModified>${String(object?.lastModified)}</LastModified></Contents>`;
  });
  const more = until < keys.length;
  const next = more ? `<NextContinuationToken>page ${String(until)}</NextContinuationToken>` : "";
  return {
    status: 200,
    body: `<?xml version="1.0"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>${BUCKET}</Name>${contents.join("")}<IsTruncated>${String(more)}</IsTruncated>${next}</ListBucketResult>`,
  };
}

/**
 * A body's MD5, as `Content-MD5` and an ETag have it.
 *
 * @param bytes - The body.
 * @returns The 16 bytes.
 */
function md5(bytes: Uint8Array): Buffer {
  return createHash("md5").update(bytes).digest();
}
