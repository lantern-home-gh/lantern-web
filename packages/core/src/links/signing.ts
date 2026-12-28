// signing.ts: signed requests between linked households: what is signed, the headers that carry it, and checking one
// against the sender's public key, with Ed25519 through WebCrypto.

// A request is signed over its method, path, timestamp, nonce, and body's SHA-256, so none of them can be changed in
// transit or by a proxy without the signature failing; the timestamp and nonce stop a recorded request being sent
// again (docs/decisions/934-stretch-scope.md).

import { createHash, randomBytes, webcrypto } from "node:crypto";
import type { Temporal } from "@app/shared";

// Node's WebCrypto, typed in every package, the worker's included, which has no DOM types (as push's VAPID signing).
const { subtle } = webcrypto;

/** The headers a signed request carries. */
export const LINK_HEADERS = {
  /** The receiver's id for the link (the sender's `peerLinkId`), which names the key to check against. */
  link: "x-lantern-link",
  /** When it was signed, in milliseconds since 1970 (UTC). */
  timestamp: "x-lantern-timestamp",
  /** 16 random bytes, base64url: never used twice on a link. */
  nonce: "x-lantern-nonce",
  /** The Ed25519 signature, base64url. */
  signature: "x-lantern-signature",
} as const;

/** How far a request's timestamp may be from the receiver's clock: either way, for clocks a little apart. */
export const MAX_SKEW_MS = 5 * 60_000;

/** How long a nonce is kept: past the skew both ways, so a request too old to have its nonce is refused as stale. */
export const NONCE_KEEP_MS = 2 * MAX_SKEW_MS;

/** What a request is: what the signature covers. */
export interface SignedParts {
  readonly method: string;
  /** The path and query, as sent. */
  readonly path: string;
  readonly body: Uint8Array;
}

/** Why a request's signature doesn't stand. */
export type SignatureFailure = "missing" | "stale" | "bad_signature";

/**
 * The bytes signed: the method, path, timestamp, nonce, and the body's SHA-256 in hex, one to a line.
 *
 * @param parts - The request.
 * @param timestamp - Its timestamp, as sent.
 * @param nonce - Its nonce, as sent.
 * @returns The message.
 */
export function signedMessage(
  parts: SignedParts,
  timestamp: string,
  nonce: string,
): Uint8Array<ArrayBuffer> {
  const digest = createHash("sha256").update(parts.body).digest("hex");
  // Copied into a plain ArrayBuffer, which WebCrypto's types want.
  return Uint8Array.from(
    new TextEncoder().encode(
      [parts.method.toUpperCase(), parts.path, timestamp, nonce, digest].join("\n"),
    ),
  );
}

/**
 * Signs a request.
 *
 * @param privateKey - This household's link key.
 * @param linkId - The link it's sent on, as the receiver knows it.
 * @param parts - The request.
 * @param now - The time it's signed.
 * @returns The headers to send with it.
 */
export async function signRequest(
  privateKey: webcrypto.CryptoKey,
  linkId: string,
  parts: SignedParts,
  now: Temporal.Instant,
): Promise<Record<string, string>> {
  const timestamp = String(now.epochMilliseconds);
  const nonce = randomBytes(16).toString("base64url");
  const signature = await subtle.sign(
    "Ed25519",
    privateKey,
    signedMessage(parts, timestamp, nonce),
  );
  return {
    [LINK_HEADERS.link]: linkId,
    [LINK_HEADERS.timestamp]: timestamp,
    [LINK_HEADERS.nonce]: nonce,
    [LINK_HEADERS.signature]: Buffer.from(signature).toString("base64url"),
  };
}

/**
 * Checks a request's signature and timestamp; its nonce is the caller's to check against those seen.
 *
 * @param publicKey - The sender's public key, raw and base64url, as the link stores it.
 * @param parts - The request as received.
 * @param headers - Its headers.
 * @param now - The receiver's time.
 * @returns Null when it stands; else why not: a header missing or malformed, a timestamp more than five minutes
 *   off, or a signature that doesn't verify (forged, or the request changed).
 */
export async function checkSignature(
  publicKey: string,
  parts: SignedParts,
  headers: Headers,
  now: Temporal.Instant,
): Promise<SignatureFailure | null> {
  const timestamp = headers.get(LINK_HEADERS.timestamp);
  const nonce = headers.get(LINK_HEADERS.nonce);
  const signature = headers.get(LINK_HEADERS.signature);
  if (
    timestamp === null ||
    !/^\d{1,16}$/.test(timestamp) ||
    nonce === null ||
    !/^[\w-]{16,64}$/.test(nonce) ||
    signature === null
  ) {
    return "missing";
  }
  if (Math.abs(now.epochMilliseconds - Number(timestamp)) > MAX_SKEW_MS) return "stale";
  try {
    const key = await subtle.importKey(
      "raw",
      Buffer.from(publicKey, "base64url"),
      "Ed25519",
      false,
      ["verify"],
    );
    const valid = await subtle.verify(
      "Ed25519",
      key,
      Buffer.from(signature, "base64url"),
      signedMessage(parts, timestamp, nonce),
    );
    return valid ? null : "bad_signature";
  } catch {
    // A key or signature that isn't Ed25519's shape is no better than a wrong one.
    return "bad_signature";
  }
}

/**
 * A new key pair, for the household's first link (`linkPublicKey`).
 *
 * @returns The public key raw and the private key as PKCS #8, both base64url.
 */
export async function generateLinkKeyPair(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = (await subtle.generateKey("Ed25519", true, [
    "sign",
    "verify",
  ])) as webcrypto.CryptoKeyPair;
  const [publicKey, privateKey] = await Promise.all([
    subtle.exportKey("raw", pair.publicKey),
    subtle.exportKey("pkcs8", pair.privateKey),
  ]);
  return {
    publicKey: Buffer.from(publicKey).toString("base64url"),
    privateKey: Buffer.from(privateKey).toString("base64url"),
  };
}

/**
 * A private key from its PKCS #8 form, for signing.
 *
 * @param pkcs8 - The key, base64url.
 * @returns The key.
 */
export function importLinkPrivateKey(pkcs8: string): Promise<webcrypto.CryptoKey> {
  return subtle.importKey("pkcs8", Buffer.from(pkcs8, "base64url"), "Ed25519", false, ["sign"]);
}
