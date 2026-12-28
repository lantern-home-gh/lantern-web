// encrypt.ts: Web Push's message encryption (RFC 8291): a payload encrypted for one browser's subscription, so the
// push service that carries it can't read it.

// The steps follow RFC 8291 Section 3 and RFC 8188's aes128gcm content coding, in one record. WebCrypto does every
// step, so no library is needed, and none sends the request with its own HTTP client, bypassing the guarded fetch
// (docs/integrations/web-push.md).

import { webcrypto } from "node:crypto";

const { subtle } = webcrypto;

/** The record size written into the header: RFC 8291's example uses 4096, the payload every push service accepts. */
const RECORD_SIZE = 4096;

/** The header's length: the salt (16), the record size (4), the key id's length (1), and the key id (65). */
const HEADER_BYTES = 16 + 4 + 1 + 65;

/** AES-GCM's tag, appended to the record. */
const TAG_BYTES = 16;

/** HKDF-Expand's one-block counter, as RFC 8291 writes its steps. */
const ONE = Uint8Array.of(0x01);

/**
 * The longest payload one push carries: RFC 8030 has push services accept a 4096-octet body. That body holds the
 * header, the payload, the padding delimiter, and the tag.
 */
export const MAX_PAYLOAD_BYTES = RECORD_SIZE - HEADER_BYTES - 1 - TAG_BYTES;

/** A subscription's keys, as the browser's `PushSubscription.toJSON()` gives them: base64url without padding. */
export interface SubscriptionKeys {
  /** The browser's P-256 ECDH public key, uncompressed (65 octets). */
  readonly p256dh: string;
  /** The browser's 16-octet authentication secret. */
  readonly auth: string;
}

/** What a test fixes; each is random for a real push. */
export interface EncryptOptions {
  /** The 16-octet salt. */
  readonly salt?: Uint8Array;
  /** Lantern's one-time ECDH key pair, extractable so its public key can go in the header. */
  readonly serverKeys?: webcrypto.CryptoKeyPair;
}

/**
 * Encrypts a payload for one subscription, as the body of a Web Push request with `Content-Encoding: aes128gcm`.
 *
 * @param keys - The subscription's keys.
 * @param payload - What the service worker receives, at most {@link MAX_PAYLOAD_BYTES}.
 * @param options - A fixed salt and key pair, for RFC 8291's example; otherwise both are new for each push.
 * @returns The request body: the header (salt, record size, and Lantern's one-time public key), then the record.
 * @throws RangeError for a payload too long, or keys of the wrong length or form.
 */
export async function encryptPayload(
  keys: SubscriptionKeys,
  payload: Uint8Array,
  options: EncryptOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  if (payload.byteLength > MAX_PAYLOAD_BYTES) {
    throw new RangeError(`A push payload is at most ${String(MAX_PAYLOAD_BYTES)} bytes.`);
  }
  const uaPublic = fromBase64Url(keys.p256dh);
  const authSecret = fromBase64Url(keys.auth);
  if (uaPublic.byteLength !== 65 || uaPublic[0] !== 0x04) {
    throw new RangeError("A subscription's p256dh key is an uncompressed P-256 point.");
  }
  if (authSecret.byteLength !== 16) {
    throw new RangeError("A subscription's auth secret is 16 bytes.");
  }
  const salt = options.salt ?? webcrypto.getRandomValues(new Uint8Array(16));
  const serverKeys =
    options.serverKeys ??
    (await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]));
  const asPublic = new Uint8Array(await subtle.exportKey("raw", serverKeys.publicKey));

  // RFC 8291 Section 3.3: the shared secret, mixed with the auth secret so a push service that saw the public keys
  // still can't derive it.
  const uaKey = await subtle.importKey(
    "raw",
    uaPublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await subtle.deriveBits({ name: "ECDH", public: uaKey }, serverKeys.privateKey, 256),
  );
  const prkKey = await hmac(authSecret, ecdhSecret);
  const keyInfo = concat(ascii("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hmac(prkKey, concat(keyInfo, ONE));

  // RFC 8188 Section 2.2 and 2.3: the content key and nonce, from the salt.
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(ascii("Content-Encoding: aes128gcm\0"), ONE))).slice(0, 16);
  const nonce = (await hmac(prk, concat(ascii("Content-Encoding: nonce\0"), ONE))).slice(0, 12);

  // One record, so it's the last: its padding delimiter is 0x02, with no padding after it (RFC 8291 Section 4).
  const aesKey = await subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const record = new Uint8Array(
    await subtle.encrypt(
      { name: "AES-GCM", iv: nonce },
      aesKey,
      concat(payload, Uint8Array.of(0x02)),
    ),
  );

  const header = new Uint8Array(HEADER_BYTES);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = asPublic.byteLength;
  header.set(asPublic, 21);
  return concat(header, record);
}

/**
 * HMAC-SHA-256, the extract and expand steps of HKDF as RFC 8291 spells them out.
 *
 * @param key - The key.
 * @param data - The message.
 * @returns The 32-octet digest.
 */
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const hmacKey = await subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return new Uint8Array(await subtle.sign("HMAC", hmacKey, data));
}

/**
 * Joins byte arrays.
 *
 * @param parts - In order.
 * @returns One array.
 */
function concat(...parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.byteLength;
  }
  return joined;
}

/**
 * A label's bytes; every label here is ASCII.
 *
 * @param text - The label, with any `\0` written in.
 * @returns Its bytes.
 */
function ascii(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/**
 * Decodes base64url, padded or not, as browsers and RFCs write keys.
 *
 * @param text - The encoded value.
 * @returns Its bytes.
 */
export function fromBase64Url(text: string): Uint8Array {
  return new Uint8Array(Buffer.from(text, "base64url"));
}

/**
 * Encodes base64url without padding, as JWTs and VAPID's `k` are written.
 *
 * @param bytes - The value.
 * @returns Its text.
 */
export function toBase64Url(bytes: Uint8Array | ArrayBuffer): string {
  return Buffer.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).toString(
    "base64url",
  );
}
