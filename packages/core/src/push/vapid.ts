// vapid.ts: Voluntary Application Server Identification (RFC 8292): the household's signing key pair, and the
// Authorization header that identifies Lantern to a push service on each request.

// A browser's subscription is bound to the public key it was made with, so only Lantern can push to it, and the push
// service can contact the household through the `sub` claim (docs/integrations/web-push.md).

import { webcrypto } from "node:crypto";
import { Temporal, nowInstant } from "@app/shared";
import { fromBase64Url, toBase64Url } from "./encrypt";

const { subtle } = webcrypto;

/** A VAPID key pair on P-256, base64url without padding. */
export interface VapidKeys {
  /** The public key, uncompressed (65 octets): the browser's `applicationServerKey`, and the header's `k`. */
  readonly publicKey: string;
  /** The private scalar `d` (32 octets). Kept encrypted at rest, never sent. */
  readonly privateKey: string;
}

/**
 * How long a signature is good for. RFC 8292 allows up to 24 hours from the request; half of that leaves room for a
 * push service whose clock is ahead of ours.
 */
const LIFETIME_HOURS = 12;

/**
 * Makes a new key pair, once per household.
 *
 * @returns The pair, encoded for storing.
 */
export async function generateVapidKeys(): Promise<VapidKeys> {
  const pair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const publicKey = toBase64Url(await subtle.exportKey("raw", pair.publicKey));
  const { d } = await subtle.exportKey("jwk", pair.privateKey);
  if (d === undefined) throw new Error("WebCrypto exported a private key without its scalar.");
  return { publicKey, privateKey: d };
}

/**
 * The Authorization header for one push request: a JWT signed with ES256 naming the push service's origin, an expiry,
 * and the contact, followed by the public key.
 *
 * @param endpoint - The subscription's endpoint; its origin is the token's audience.
 * @param keys - The household's key pair.
 * @param subject - A `mailto:` or `https:` contact for the push service (RFC 8292 Section 2.1).
 * @param now - The time the request is made.
 * @returns The header's value, `vapid t=<jwt>, k=<public key>`.
 * @throws TypeError for an endpoint that isn't a URL; Error for keys WebCrypto can't import.
 */
export async function vapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
  subject: string,
  now: Temporal.Instant = nowInstant(),
): Promise<string> {
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(now.add({ hours: LIFETIME_HOURS }).epochMilliseconds / 1000),
    sub: subject,
  };
  const signingInput = `${json64({ typ: "JWT", alg: "ES256" })}.${json64(claims)}`;
  // WebCrypto's ECDSA signature is r and s, 32 octets each, which is the form JWS's ES256 wants (RFC 7518 Section
  // 3.4), so it needs no conversion from DER.
  const signature = await subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    await signingKey(keys),
    new TextEncoder().encode(signingInput),
  );
  return `vapid t=${signingInput}.${toBase64Url(signature)}, k=${keys.publicKey}`;
}

/**
 * Imports the private key for signing, from its scalar and the public point it belongs to.
 *
 * @param keys - The household's key pair.
 * @returns The key.
 * @throws RangeError for a public key that isn't an uncompressed point.
 */
async function signingKey(keys: VapidKeys): Promise<webcrypto.CryptoKey> {
  const point = fromBase64Url(keys.publicKey);
  if (point.byteLength !== 65 || point[0] !== 0x04) {
    throw new RangeError("A VAPID public key is an uncompressed P-256 point.");
  }
  return subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: toBase64Url(point.slice(1, 33)),
      y: toBase64Url(point.slice(33)),
      d: keys.privateKey,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
}

/**
 * A JWT part: JSON, then base64url.
 *
 * @param value - The header or the claims.
 * @returns The encoded part.
 */
function json64(value: object): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}
