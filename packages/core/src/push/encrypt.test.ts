// encrypt.test.ts: Web Push's message encryption against RFC 8291's worked example, and the limits it refuses.

import { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MAX_PAYLOAD_BYTES, encryptPayload, fromBase64Url, toBase64Url } from "./encrypt";

// RFC 8291 Appendix A, with the line breaks taken out.
const EXAMPLE = {
  plaintext: "When I grow up, I want to be a watermelon",
  asPublic:
    "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  uaPublic:
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
    "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
    "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

/**
 * The example's application server key pair, as WebCrypto keys.
 *
 * @returns The pair.
 */
async function exampleServerKeys(): Promise<webcrypto.CryptoKeyPair> {
  const point = fromBase64Url(EXAMPLE.asPublic);
  const jwk = {
    kty: "EC",
    crv: "P-256",
    x: toBase64Url(point.slice(1, 33)),
    y: toBase64Url(point.slice(33)),
  };
  const algorithm = { name: "ECDH", namedCurve: "P-256" };
  const { subtle } = webcrypto;
  return {
    privateKey: await subtle.importKey("jwk", { ...jwk, d: EXAMPLE.asPrivate }, algorithm, false, [
      "deriveBits",
    ]),
    publicKey: await subtle.importKey("raw", point, algorithm, true, []),
  };
}

describe("encryptPayload", () => {
  it("gives RFC 8291's example body, byte for byte", async () => {
    const body = await encryptPayload(
      { p256dh: EXAMPLE.uaPublic, auth: EXAMPLE.auth },
      new TextEncoder().encode(EXAMPLE.plaintext),
      { salt: fromBase64Url(EXAMPLE.salt), serverKeys: await exampleServerKeys() },
    );
    expect(toBase64Url(body)).toBe(EXAMPLE.body);
  });

  // A fresh salt and key pair each time, so two pushes of the same words never look alike to the push service.
  it("is different each time without fixed inputs, with the header's sizes", async () => {
    const keys = { p256dh: EXAMPLE.uaPublic, auth: EXAMPLE.auth };
    const payload = new TextEncoder().encode("{}");
    const [first, second] = await Promise.all([
      encryptPayload(keys, payload),
      encryptPayload(keys, payload),
    ]);
    expect(toBase64Url(first)).not.toBe(toBase64Url(second));
    expect(first.byteLength).toBe(86 + payload.byteLength + 1 + 16);
    expect(new DataView(first.buffer).getUint32(16)).toBe(4096);
    expect(first[20]).toBe(65);
    expect(first[21]).toBe(0x04);
  });

  it("fills a push service's 4096 bytes at most", async () => {
    const keys = { p256dh: EXAMPLE.uaPublic, auth: EXAMPLE.auth };
    const body = await encryptPayload(keys, new Uint8Array(MAX_PAYLOAD_BYTES));
    expect(body.byteLength).toBe(4096);
    await expect(encryptPayload(keys, new Uint8Array(MAX_PAYLOAD_BYTES + 1))).rejects.toThrow(
      RangeError,
    );
  });

  it("refuses keys of the wrong form", async () => {
    const payload = new Uint8Array(1);
    await expect(
      encryptPayload({ p256dh: EXAMPLE.auth, auth: EXAMPLE.auth }, payload),
    ).rejects.toThrow(/p256dh/);
    await expect(
      encryptPayload({ p256dh: EXAMPLE.uaPublic, auth: `${EXAMPLE.salt}AA` }, payload),
    ).rejects.toThrow(/auth/);
  });
});
