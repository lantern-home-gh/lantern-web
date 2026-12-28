// signing.test.ts: signed requests between households: a request signed and checked, and each way one fails: a header
// gone, a time too far off, a changed method, path, or body, another household's key, and garbage.

import { Temporal } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  LINK_HEADERS,
  checkSignature,
  generateLinkKeyPair,
  importLinkPrivateKey,
  signRequest,
} from "./signing";

const NOW = Temporal.Instant.from("2031-03-03T10:00:00Z");
const LINK = "0190f3a0-0000-7000-8000-0000000000aa";
const PARTS = {
  method: "POST",
  path: "/api/v1/link/ping",
  body: new TextEncoder().encode('{"hello":true}'),
};

/**
 * A pair, and a request it signed.
 *
 * @returns The public key and the request's headers.
 */
async function signed() {
  const pair = await generateLinkKeyPair();
  const headers = new Headers(
    await signRequest(await importLinkPrivateKey(pair.privateKey), LINK, PARTS, NOW),
  );
  return { publicKey: pair.publicKey, headers };
}

describe("signed requests", () => {
  it("LNK-2: a request checks against its sender's key, within five minutes either way", async () => {
    const { publicKey, headers } = await signed();
    expect(headers.get(LINK_HEADERS.link)).toBe(LINK);
    for (const minutes of [-5, 0, 5]) {
      expect(await checkSignature(publicKey, PARTS, headers, NOW.add({ minutes }))).toBeNull();
    }
    expect(await checkSignature(publicKey, PARTS, headers, NOW.add({ minutes: 6 }))).toBe("stale");
    expect(await checkSignature(publicKey, PARTS, headers, NOW.subtract({ minutes: 6 }))).toBe(
      "stale",
    );
  });

  // Each part the signature covers: a proxy, or anyone in between, changing one breaks it.
  it("LNK-2: a changed method, path, or body, or another household's key, doesn't check", async () => {
    const { publicKey, headers } = await signed();
    for (const changed of [
      { ...PARTS, method: "PUT" },
      { ...PARTS, path: "/api/v1/link/unlink" },
      { ...PARTS, body: new TextEncoder().encode('{"hello":false}') },
    ]) {
      expect(await checkSignature(publicKey, changed, headers, NOW)).toBe("bad_signature");
    }
    const other = await generateLinkKeyPair();
    expect(await checkSignature(other.publicKey, PARTS, headers, NOW)).toBe("bad_signature");
    expect(await checkSignature("not-a-key", PARTS, headers, NOW)).toBe("bad_signature");
  });

  it("LNK-2: a request without its headers, or with malformed ones, is unsigned", async () => {
    const { publicKey, headers } = await signed();
    for (const name of [LINK_HEADERS.timestamp, LINK_HEADERS.nonce, LINK_HEADERS.signature]) {
      const without = new Headers(headers);
      without.delete(name);
      expect(await checkSignature(publicKey, PARTS, without, NOW)).toBe("missing");
    }
    const odd = new Headers(headers);
    odd.set(LINK_HEADERS.timestamp, "yesterday");
    expect(await checkSignature(publicKey, PARTS, odd, NOW)).toBe("missing");
  });
});
