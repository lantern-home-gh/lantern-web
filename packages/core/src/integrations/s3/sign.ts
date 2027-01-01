// sign.ts: signs a request to S3-compatible storage with AWS Signature Version 4: the Authorization header, from the
// request's own parts and the secret key.

// The steps and their names are AWS's (docs/integrations/s3.md, "Signing"). Everything here is pure, and sign.test.ts
// checks it against the examples AWS publishes.

import { createHash, createHmac } from "node:crypto";
import type { Temporal } from "@app/shared";

/** The key a request is signed with, and the region it's signed for. */
export interface S3Key {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly region: string;
}

/** A request's parts, written as they're sent: the server works the signature out again from what it receives. */
export interface SignedParts {
  readonly method: string;
  /** The path, encoded with {@link encodePath}. */
  readonly path: string;
  /** The query from {@link encodeQuery}, without its question mark. */
  readonly query: string;
  /** Every header to sign, its name in lower case, `host`, `x-amz-date`, and every other `x-amz-*` included. */
  readonly headers: Readonly<Record<string, string>>;
  /** The body's SHA-256 in hex, as `x-amz-content-sha256` says it. */
  readonly payloadHash: string;
}

/**
 * Encodes text for a path or a query as AWS does: every byte but letters, digits, and `-._~`.
 *
 * @param text - The text.
 * @returns It, encoded.
 */
function uriEncode(text: string): string {
  // encodeURIComponent leaves these five as they are, which AWS doesn't.
  return encodeURIComponent(text).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * Encodes an object's key, or a bucket and key, for a URL's path. Its slashes stay.
 *
 * @param path - The key.
 * @returns It, encoded, without a slash in front.
 */
export function encodePath(path: string): string {
  return path.split("/").map(uriEncode).join("/");
}

/**
 * Writes a query in the order AWS signs it: by name, once encoded.
 *
 * @param query - The parameters.
 * @returns The query, without its question mark; empty for none.
 */
export function encodeQuery(query: Readonly<Record<string, string>>): string {
  return Object.entries(query)
    .map(([name, value]) => [uriEncode(name), uriEncode(value)] as const)
    .sort(byName)
    .map((pair) => pair.join("="))
    .join("&");
}

/**
 * Writes an instant as `x-amz-date` has it.
 *
 * @param at - The time, by the server's clock.
 * @returns Such as `20130524T000000Z`.
 */
export function amzDate(at: Temporal.Instant): string {
  return at.toString({ smallestUnit: "second" }).replace(/[-:]/g, "");
}

/**
 * A body's SHA-256.
 *
 * @param data - The body; an empty string for none.
 * @returns It, in hex.
 */
export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/**
 * Signs a request.
 *
 * @param parts - The request.
 * @param key - The key and region.
 * @returns The `Authorization` header's value.
 */
export function authorizationFor(parts: SignedParts, key: S3Key): string {
  const headers = Object.entries(parts.headers).sort(byName);
  const names = headers.map(([name]) => name).join(";");
  const canonical = [
    parts.method,
    parts.path,
    parts.query,
    ...headers.map(([name, value]) => `${name}:${value.trim()}`),
    "",
    names,
    parts.payloadHash,
  ].join("\n");
  const date = parts.headers["x-amz-date"] ?? "";
  const day = date.slice(0, 8);
  const scope = `${day}/${key.region}/s3/aws4_request`;
  const text = ["AWS4-HMAC-SHA256", date, scope, sha256Hex(canonical)].join("\n");
  // A key of its own for each day, region, and service, so what's sent never leads back to the secret itself.
  const signingKey = [day, key.region, "s3", "aws4_request"].reduce<string | Buffer>(
    (secret, part) => hmac(secret, part),
    `AWS4${key.secretAccessKey}`,
  );
  const signature = hmac(signingKey, text).toString("hex");
  // With the spaces every AWS SDK writes, which is what services are tried with. AWS's examples leave them out.
  return `AWS4-HMAC-SHA256 Credential=${key.accessKeyId}/${scope}, SignedHeaders=${names}, Signature=${signature}`;
}

/**
 * Orders pairs by name, by their characters' codes rather than any language's order.
 *
 * @param a - One pair.
 * @param b - Another.
 * @returns Below zero when `a` comes first.
 */
function byName(a: readonly [string, string], b: readonly [string, string]): number {
  return a[0] < b[0] ? -1 : 1;
}

/**
 * HMAC-SHA-256.
 *
 * @param key - The key.
 * @param text - What's signed.
 * @returns The 32 bytes.
 */
function hmac(key: string | Buffer, text: string): Buffer {
  return createHmac("sha256", key).update(text).digest();
}
