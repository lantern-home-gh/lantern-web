// verify.int.test.ts: a linked household's request checked against a real database, as a route will: one that stands,
// and a forged, replayed, stale, unsigned, malformed link id's, or unknown link's, each refused with its code.

// The household's own key is made once and kept; its private half is stored encrypted.

import type { webcrypto } from "node:crypto";
import { nowInstant } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../db";
import { linkPrivateKey, linkPublicKey } from "./keys";
import { linkKeyLookup } from "./links";
import { LINK_HEADERS, generateLinkKeyPair, importLinkPrivateKey, signRequest } from "./signing";
import { verifyLinkRequest, type ReceivedRequest } from "./verify";

const db = getDb();
const SECRET = "0123456789abcdef0123456789abcdef";
const LINK = "0190f3a0-0000-7000-8000-0000000000aa";
const PATH = "/api/v1/link/ping";
const BODY = new TextEncoder().encode("{}");

beforeAll(async () => {
  // Nonces belong to a link (#945's foreign key); the tests pass their own keys, so the row's key isn't read.
  await db.link.create({
    data: {
      id: LINK,
      peerLinkId: "0190f3a0-0000-7000-8000-0000000000bb",
      peerName: "Garcia",
      peerAddress: "https://garcia.example.com",
      peerPublicKey: "A".repeat(43),
    },
  });
});

afterAll(async () => {
  await db.$disconnect();
});

/**
 * A request signed with a key, now or at another time.
 *
 * @param privateKey - The signing key.
 * @param offsetMinutes - How far from now it was signed.
 * @returns The request as received.
 */
async function request(
  privateKey: webcrypto.CryptoKey,
  offsetMinutes = 0,
): Promise<ReceivedRequest> {
  const headers = await signRequest(
    privateKey,
    LINK,
    { method: "POST", path: PATH, body: BODY },
    nowInstant().add({ minutes: offsetMinutes }),
  );
  return { method: "POST", path: PATH, headers: new Headers(headers), body: BODY };
}

describe("verifyLinkRequest", () => {
  it("LNK-2: makes this household's key once, keeping its private half encrypted", async () => {
    const first = await linkPublicKey(db, { secret: SECRET });
    expect(await linkPublicKey(db, { secret: SECRET })).toBe(first);
    const row = await db.linkKey.findUniqueOrThrow({ where: { singleton: true } });
    expect(row.privateKeyEncrypted).toMatch(/^v1\./);
    await expect(linkPrivateKey(db, { secret: SECRET })).resolves.toBeDefined();
  });

  it("LNK-2: accepts a signed request once, and refuses it again as a replay", async () => {
    const pair = await generateLinkKeyPair();
    const keyFor = (id: string) => Promise.resolve(id === LINK ? pair.publicKey : null);
    const signed = await request(await importLinkPrivateKey(pair.privateKey));
    expect(await verifyLinkRequest(db, signed, keyFor)).toBe(LINK);
    await expect(verifyLinkRequest(db, signed, keyFor)).rejects.toMatchObject({
      name: "UnauthenticatedError",
      code: "link_replayed",
    });
  });

  it("LNK-2: refuses a forged, a stale, an unsigned, and an unknown link's request, keeping none of their nonces", async () => {
    const pair = await generateLinkKeyPair();
    const forger = await generateLinkKeyPair();
    const keyFor = (id: string) => Promise.resolve(id === LINK ? pair.publicKey : null);
    const before = await db.linkNonce.count();
    const forged = await request(await importLinkPrivateKey(forger.privateKey));
    await expect(verifyLinkRequest(db, forged, keyFor)).rejects.toMatchObject({
      code: "link_bad_signature",
    });
    const stale = await request(await importLinkPrivateKey(pair.privateKey), -10);
    await expect(verifyLinkRequest(db, stale, keyFor)).rejects.toMatchObject({
      code: "link_stale",
    });
    await expect(
      verifyLinkRequest(
        db,
        { method: "POST", path: PATH, headers: new Headers(), body: BODY },
        keyFor,
      ),
    ).rejects.toMatchObject({ code: "link_unsigned" });
    await expect(verifyLinkRequest(db, forged, () => Promise.resolve(null))).rejects.toMatchObject({
      code: "link_unknown",
    });
    expect(await db.linkNonce.count()).toBe(before);
  });

  // A page of the album is often being asked for as the households are unlinked. It was a 500, reported as Lantern's.
  it("LNK-2: refuses a request whose link goes while it's checked, as for any link it doesn't have", async () => {
    const pair = await generateLinkKeyPair();
    const signed = await request(await importLinkPrivateKey(pair.privateKey));
    const going = "0190f3a0-0000-7000-8000-0000000000ac";
    const headers = new Headers(signed.headers);
    headers.set(LINK_HEADERS.link, going);
    await expect(
      verifyLinkRequest(db, { ...signed, headers }, () => Promise.resolve(pair.publicKey)),
    ).rejects.toMatchObject({ name: "UnauthenticatedError", code: "link_unknown" });
  });

  // #1377: 36 characters of hex and dashes that aren't a UUID reached the `uuid` column's lookup, a 500 on a public
  // route, before the id was checked as a UUID.
  it("LNK-2: refuses a link id that isn't a UUID as unsigned, before looking it up", async () => {
    const pair = await generateLinkKeyPair();
    const signed = await request(await importLinkPrivateKey(pair.privateKey));
    for (const malformed of [
      "-".repeat(36),
      "0190f3a0-0000-7000-8000-0000000000aa".replace(/-/g, "a"),
    ]) {
      const headers = new Headers(signed.headers);
      headers.set(LINK_HEADERS.link, malformed);
      await expect(
        verifyLinkRequest(db, { ...signed, headers }, linkKeyLookup(db)),
      ).rejects.toMatchObject({ code: "link_unsigned" });
    }
  });

  // It's asked for every picture the other household's screens show, so these two are written once a minute at most.
  it("LNK-2: clears nonces past ten minutes and notes the last contact once a minute, and still refuses every replay", async () => {
    const pair = await generateLinkKeyPair();
    const key = await importLinkPrivateKey(pair.privateKey);
    const keyFor = () => Promise.resolve(pair.publicKey);
    const old = { linkId: LINK, nonce: "old-nonce-old-nonce-1", seenAt: new Date(0) };
    const isOldThere = async () =>
      (await db.linkNonce.count({ where: { nonce: old.nonce } })) === 1;
    const contact = async () =>
      (await db.link.findUniqueOrThrow({ where: { id: LINK } })).lastContactAt?.getTime();
    const now = nowInstant();
    // A clock set back since leaves a contact that hasn't been yet, which mustn't stop either for good.
    for (const before of [null, now.subtract({ seconds: 61 }), now.add({ hours: 24 })]) {
      const lastContactAt = before === null ? null : new Date(before.epochMilliseconds);
      await db.link.update({ where: { id: LINK }, data: { lastContactAt } });
      await db.linkNonce.create({ data: old });
      await verifyLinkRequest(db, await request(key), keyFor, now);
      expect(await isOldThere()).toBe(false);
      expect(await contact()).toBe(now.epochMilliseconds);
    }

    await db.linkNonce.create({ data: old });
    const signed = await request(key);
    const soon = now.add({ seconds: 30 });
    await verifyLinkRequest(db, signed, keyFor, soon);
    expect(await isOldThere()).toBe(true);
    expect(await contact()).toBe(now.epochMilliseconds);
    for (const seconds of [30, 61, 240]) {
      await expect(
        verifyLinkRequest(db, signed, keyFor, now.add({ seconds })),
      ).rejects.toMatchObject({ code: "link_replayed" });
    }
  });
});
