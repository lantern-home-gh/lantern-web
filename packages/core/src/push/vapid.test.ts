// vapid.test.ts: VAPID's Authorization header verifies with the household's public key and carries the claims RFC
// 8292 requires.

import { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Temporal } from "@app/shared";
import { fromBase64Url } from "./encrypt";
import { generateVapidKeys, vapidAuthorization } from "./vapid";

const NOW = Temporal.Instant.from("2031-03-12T07:30:00Z");

/**
 * Splits the header into its token's parts and its key.
 *
 * @param header - The Authorization header's value.
 * @returns The token's three parts, and `k`.
 * @throws Error for a header in another form.
 */
function parse(header: string): { parts: string[]; k: string } {
  const match = /^vapid t=(?<token>[^,]+), k=(?<k>.+)$/.exec(header);
  const { token, k } = match?.groups ?? {};
  if (token === undefined || k === undefined) throw new Error(`Not a vapid header: ${header}`);
  return { parts: token.split("."), k };
}

describe("vapidAuthorization", () => {
  it("signs a token that the public key verifies, for the push service's origin", async () => {
    const keys = await generateVapidKeys();
    const header = await vapidAuthorization(
      "https://web.push.apple.com/QGuQyavXutnMx/a/long/path?x=1",
      keys,
      "https://lantern.example.org",
      NOW,
    );
    const { parts, k } = parse(header);
    expect(k).toBe(keys.publicKey);
    expect(parts).toHaveLength(3);
    const [head, claims, signature] = parts as [string, string, string];
    expect(JSON.parse(Buffer.from(head, "base64url").toString())).toEqual({
      typ: "JWT",
      alg: "ES256",
    });
    expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toEqual({
      aud: "https://web.push.apple.com",
      // 12 hours on, inside RFC 8292's 24.
      exp: NOW.epochMilliseconds / 1000 + 12 * 3600,
      sub: "https://lantern.example.org",
    });

    const { subtle } = webcrypto;
    const publicKey = await subtle.importKey(
      "raw",
      fromBase64Url(keys.publicKey),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const signed = new TextEncoder().encode(`${head}.${claims}`);
    const raw = fromBase64Url(signature);
    // ES256's signature is r and s, 64 octets, not DER.
    expect(raw.byteLength).toBe(64);
    expect(await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, publicKey, raw, signed)).toBe(
      true,
    );
  });

  it("makes a new pair each time, a 65-octet point and a 32-octet scalar", async () => {
    const [first, second] = await Promise.all([generateVapidKeys(), generateVapidKeys()]);
    expect(first.publicKey).not.toBe(second.publicKey);
    expect(fromBase64Url(first.publicKey).byteLength).toBe(65);
    expect(fromBase64Url(first.privateKey).byteLength).toBe(32);
  });

  it("refuses a public key that isn't a point", async () => {
    const keys = await generateVapidKeys();
    await expect(
      vapidAuthorization(
        "https://fcm.googleapis.com/fcm/send/x",
        { ...keys, publicKey: keys.privateKey },
        "mailto:a@b.c",
      ),
    ).rejects.toThrow(RangeError);
  });
});
