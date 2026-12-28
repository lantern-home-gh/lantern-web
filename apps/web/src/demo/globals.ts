// globals.ts: the Node globals the server code reads, made before anything else in the demo's bundle loads.

// Bun's browser polyfill for Buffer predates `base64url`, which the server uses for tokens and ids, so its encoding
// and decoding go through `base64` here, on the one Buffer every module shares.

import { Buffer } from "buffer";

// `process.env` is the server's configuration, which startDemoServer fills in; and some packages use Buffer without
// importing it, as Node lets them. A browser has neither.
if (!Reflect.has(globalThis, "process")) Reflect.set(globalThis, "process", { env: {} });
if (!Reflect.has(globalThis, "Buffer")) Reflect.set(globalThis, "Buffer", Buffer);

// NOTE: a browser defines SharedArrayBuffer only on a cross-origin-isolated page, which the demo's isn't, yet Prisma's
// client checks raw query parameters with an unguarded `instanceof SharedArrayBuffer`, which then throws a
// ReferenceError on the first raw query. A constructor nothing is an instance of answers those checks; one that throws
// when called keeps code that wants real shared memory from running on a stand-in.
/**
 * The stand-in for SharedArrayBuffer: a constructor, so `instanceof` works, that refuses to make one.
 *
 * @throws {TypeError} Always.
 */
function unavailableSharedArrayBuffer(): never {
  throw new TypeError("SharedArrayBuffer isn't available on this page");
}
if (!Reflect.has(globalThis, "SharedArrayBuffer")) {
  Reflect.set(globalThis, "SharedArrayBuffer", unavailableSharedArrayBuffer);
}

const BASE64URL = "base64url";

/**
 * `base64url` text as `base64`.
 *
 * @param text - The `base64url` text.
 * @returns The same bytes as padded `base64`.
 */
function toBase64(text: string): string {
  const base64 = text.replaceAll("-", "+").replaceAll("_", "/");
  return base64 + "=".repeat((4 - (base64.length % 4)) % 4);
}

const from = Buffer.from.bind(Buffer) as (...args: unknown[]) => Buffer;
const byteLength = Buffer.byteLength.bind(Buffer) as (...args: unknown[]) => number;
const isEncoding = Buffer.isEncoding.bind(Buffer);
/** The polyfill's own `toString`, taken before it's replaced. */
const toString = Object.getOwnPropertyDescriptor(Buffer.prototype, "toString")?.value as (
  this: Buffer,
  encoding?: string,
  start?: number,
  end?: number,
) => string;

Object.assign(Buffer, {
  from(...args: unknown[]): Buffer {
    const [value, encoding] = args;
    if (typeof value === "string" && encoding === BASE64URL) return from(toBase64(value), "base64");
    return from(...args);
  },
  byteLength(...args: unknown[]): number {
    const [value, encoding] = args;
    if (typeof value === "string" && encoding === BASE64URL) {
      return byteLength(toBase64(value), "base64");
    }
    return byteLength(...args);
  },
  isEncoding(encoding: string): boolean {
    return encoding === BASE64URL || isEncoding(encoding);
  },
});

Object.assign(Buffer.prototype, {
  toString(this: Buffer, encoding?: string, start?: number, end?: number): string {
    if (encoding !== BASE64URL) return toString.call(this, encoding, start, end);
    return toString
      .call(this, "base64", start, end)
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  },
});
