// crypto.ts: the demo's node:crypto: what the server calls of it, on WebCrypto and @noble/hashes.

// Node's hashing is synchronous where WebCrypto's isn't, so hashes, HMACs, HKDF, and scrypt come from @noble/hashes.
// AES-GCM (secrets at rest) isn't here: the demo keeps no integration secrets, so those calls throw as stubs.

import { Buffer } from "buffer";
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { scrypt as nobleScrypt } from "@noble/hashes/scrypt.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";

/** WebCrypto, which Node exposes as `crypto.webcrypto`. */
export const webcrypto = globalThis.crypto;

/** Bytes or text, as Node's hash and key functions take them. */
type Input = string | Uint8Array;

/**
 * Text as UTF-8, or bytes as they are.
 *
 * @param input - Text or bytes.
 * @returns The bytes.
 */
function bytes(input: Input): Uint8Array {
  return typeof input === "string" ? new TextEncoder().encode(input) : input;
}

/** The hashes the server names. */
const HASHES = { sha256, sha512 } as const;

/**
 * The hash a name stands for.
 *
 * @param name - `sha256` or `sha512`.
 * @returns The hash.
 * @throws Error for any other.
 */
function hashFor(name: string): (typeof HASHES)[keyof typeof HASHES] {
  const key = name.toLowerCase();
  if (!Object.hasOwn(HASHES, key)) throw new Error(`node:crypto hash ${name} isn't in the demo`);
  return HASHES[key as keyof typeof HASHES];
}

/**
 * Random bytes.
 *
 * @param size - How many.
 * @returns A Buffer of them.
 */
export function randomBytes(size: number): Buffer {
  const out = new Uint8Array(size);
  globalThis.crypto.getRandomValues(out);
  return Buffer.from(out);
}

/**
 * A random whole number in [min, max), or [0, min) given one bound, without modulo bias.
 *
 * @param min - The lower bound, or the upper bound alone.
 * @param max - The upper bound, exclusive.
 * @returns The number.
 */
export function randomInt(min: number, max?: number): number {
  const [low, high] = max === undefined ? [0, min] : [min, max];
  const range = high - low;
  const limit = Math.floor(0x1_0000_0000 / range) * range;
  const word = new Uint32Array(1);
  do globalThis.crypto.getRandomValues(word);
  while ((word[0] ?? 0) >= limit);
  return low + ((word[0] ?? 0) % range);
}

/**
 * A random version-4 UUID.
 *
 * @returns The UUID.
 */
export function randomUUID(): string {
  return globalThis.crypto.randomUUID();
}

/** A hash or HMAC being fed, as Node's `Hash` and `Hmac` are. */
class Digest {
  private readonly parts: Uint8Array[] = [];

  /**
   * A digest that finishes with a function of everything fed to it.
   *
   * @param finish - Hashes the fed bytes.
   */
  constructor(private readonly finish: (data: Uint8Array) => Uint8Array) {}

  /**
   * Feeds bytes or text.
   *
   * @param data - What to feed.
   * @returns The digest, for chaining.
   */
  update(data: Input): this {
    this.parts.push(bytes(data));
    return this;
  }

  /**
   * Finishes the digest.
   *
   * @param encoding - `hex`, `base64`, or `base64url` for text; none for a Buffer.
   * @returns The digest.
   */
  digest(encoding?: BufferEncoding): Buffer | string {
    const result = Buffer.from(this.finish(Buffer.concat(this.parts)));
    return encoding === undefined ? result : result.toString(encoding);
  }
}

/**
 * A hash, fed with `update` and finished with `digest`.
 *
 * @param algorithm - `sha256` or `sha512`.
 * @returns The hash.
 */
export function createHash(algorithm: string): Digest {
  const hash = hashFor(algorithm);
  return new Digest((data) => hash(data));
}

/**
 * An HMAC, fed with `update` and finished with `digest`.
 *
 * @param algorithm - `sha256` or `sha512`.
 * @param key - The key.
 * @returns The HMAC.
 */
export function createHmac(algorithm: string, key: Input): Digest {
  const hash = hashFor(algorithm);
  return new Digest((data) => hmac(hash, bytes(key), data));
}

/**
 * HKDF, synchronously.
 *
 * @param digest - `sha256` or `sha512`.
 * @param key - The input key.
 * @param salt - The salt.
 * @param info - The context.
 * @param length - The output's length in bytes.
 * @returns The derived key.
 */
export function hkdfSync(
  digest: string,
  key: Input,
  salt: Input,
  info: Input,
  length: number,
): ArrayBuffer {
  const out = hkdf(hashFor(digest), bytes(key), bytes(salt), bytes(info), length);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

/**
 * Compares two byte strings in constant time.
 *
 * @param a - One.
 * @param b - The other, of the same length.
 * @returns Whether they're equal.
 * @throws RangeError when their lengths differ, as Node's does.
 */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) throw new RangeError("Input buffers must have the same byte length");
  let difference = 0;
  // eslint-disable-next-line no-bitwise -- comparing bits without an early exit is the point
  for (const [index, value] of a.entries()) difference |= value ^ (b[index] ?? 0);
  return difference === 0;
}

/** scrypt's cost parameters, under Node's names. */
interface ScryptOptions {
  readonly N?: number;
  readonly r?: number;
  readonly p?: number;
  readonly cost?: number;
  readonly blockSize?: number;
  readonly parallelization?: number;
  readonly maxmem?: number;
}

/**
 * scrypt, with Node's callback.
 *
 * @param password - The password.
 * @param salt - The salt.
 * @param keylen - The key's length in bytes.
 * @param options - The cost parameters.
 * @param callback - Called with the key, or an error.
 */
export function scrypt(
  password: Input,
  salt: Input,
  keylen: number,
  options: ScryptOptions,
  callback: (error: Error | null, key: Buffer) => void,
): void {
  try {
    const key = nobleScrypt(bytes(password), bytes(salt), {
      N: options.N ?? options.cost ?? 16_384,
      r: options.r ?? options.blockSize ?? 8,
      p: options.p ?? options.parallelization ?? 1,
      dkLen: keylen,
    });
    callback(null, Buffer.from(key));
  } catch (error) {
    callback(error instanceof Error ? error : new Error(String(error)), Buffer.alloc(0));
  }
}
