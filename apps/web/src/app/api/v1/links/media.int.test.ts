// media.int.test.ts: GET /api/v1/links/media/:id, which a linked household asks for a shared photo, both sides in one
// database: a photo in an album shared with the link, signed, and nothing else; and B's own screen showing it.

// As in albums-sharing.int.test.ts, B's requests go straight to A's route handlers, but for the last of them, where A
// is served over HTTP and B asks as it would in real use. 404 for a photo in an album not shared, a hidden one, or one
// whose album stopped being shared; 401 for an unsigned request.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import {
  acceptLinkInvitation,
  deriveKey,
  encryptSecret,
  fetchLinked,
  getDb,
  linkPrivateKey,
  receiveSharedAlbum,
  shareAlbum,
  unshareAlbum,
  writePhotoFiles,
} from "@app/core";
import { linkInvitationResponseSchema, mediaKey } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  fakeImmich,
  serveFakeImmich,
} from "../../../../../../../packages/core/src/integrations/immich/test-support";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { GET as VIEW } from "../media/[key]/route";
import { POST as ACCEPT } from "./accept/route";
import { POST as INVITE } from "./invitations/route";
import { GET as MEDIA } from "./media/[id]/route";

vi.mock("@/server/principal", () => import("../events/test-support"));

const db = getDb();
let seed: EventSeed;
/** A's id for the link, the side that shares. */
let sharing = "";
let summerId = "";

const BEACH = "0190f3a0-0000-7000-8000-00000000be01";
const HIDDEN = "0190f3a0-0000-7000-8000-00000000be02";
const ELSEWHERE = "0190f3a0-0000-7000-8000-00000000be03";
const BYTES = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]);
const SMALL = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 5]);

/**
 * The network between the two sides: a request goes to the other household's route handler.
 *
 * @param input - The address.
 * @param init - The request.
 * @returns The handler's answer.
 * @throws Error for a path the test doesn't route.
 */
const network: typeof fetch = (input, init) => {
  const request = new Request(input, init);
  const { pathname } = new URL(request.url);
  if (pathname === "/api/v1/links/accept") {
    return ACCEPT(request, { params: Promise.resolve({}) });
  }
  const media = /^\/api\/v1\/links\/media\/([^/]+)$/.exec(pathname);
  if (media !== null) return MEDIA(request, { params: Promise.resolve({ id: media[1] }) });
  throw new Error(`No route for ${request.url}`);
};

/**
 * A ready Immich photo at A, with its files.
 *
 * @param id - Its id.
 * @param hidden - Whether an adult hid it.
 * @returns Its id.
 */
async function photo(id: string, hidden = false): Promise<string> {
  const display = mediaKey(id, "display", "webp");
  const thumb = mediaKey(id, "thumb", "webp");
  await db.photo.create({
    data: { id, displayKey: display, thumbKey: thumb, source: "immich", hidden },
  });
  await writePhotoFiles(id, [
    { key: display, bytes: BYTES },
    { key: thumb, bytes: SMALL },
  ]);
  return id;
}

/**
 * B fetches a photo from A, signed, as B's media route does.
 *
 * @param id - The photo.
 * @param query - The size.
 * @param fetch - How the request gets to A.
 * @returns A's answer.
 */
async function fetchFromA(id: string, query = "", fetch = network): Promise<Response> {
  // B's row: its peer is A, which knows the link by A's own id.
  const link = await db.link.findFirstOrThrow({ where: { peerLinkId: sharing } });
  return fetchLinked(
    await linkPrivateKey(db),
    {
      address: link.peerAddress,
      path: `/api/v1/links/media/${id}${query}`,
      linkId: link.peerLinkId,
    },
    { fetch },
  );
}

beforeAll(async () => {
  seed = await seedCalendar();
  summerId = (
    await db.album.create({
      data: {
        name: "Summer",
        immichAlbumId: "0190f3a0-0000-7000-8000-00000000a100",
        photos: {
          create: [{ photoId: await photo(BEACH) }, { photoId: await photo(HIDDEN, true) }],
        },
      },
    })
  ).id;
  await db.album.create({
    data: {
      name: "Not shared",
      immichAlbumId: "0190f3a0-0000-7000-8000-00000000a200",
      photos: { create: [{ photoId: await photo(ELSEWHERE) }] },
    },
  });
  const invited = await call(INVITE, "POST", "/api/v1/links/invitations", {
    principal: seed.admin,
  });
  const { code } = linkInvitationResponseSchema.parse(await invited.json());
  await acceptLinkInvitation(db, seed.admin, code, { fetch: network, address: "http://b.local" });
  sharing = (await db.link.findFirstOrThrow({ where: { peerAddress: "http://b.local" } })).id;
  await shareAlbum(db, seed.admin, sharing, summerId);
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("GET /api/v1/links/media/:id", () => {
  it("LNK-2: sends a shared photo's display rendition to the link it's shared with", async () => {
    const answer = await fetchFromA(BEACH);
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe("image/webp");
    expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(new Uint8Array(await answer.arrayBuffer())).toEqual(BYTES);
  });

  it("LNK-2: sends the thumbnail when that's asked for, and the signature covers the size", async () => {
    const small = await fetchFromA(BEACH, "?size=thumb");
    expect(new Uint8Array(await small.arrayBuffer())).toEqual(SMALL);
    // A size from a later version.
    const unknown = await fetchFromA(BEACH, "?size=huge");
    expect(new Uint8Array(await unknown.arrayBuffer())).toEqual(BYTES);
    const changed = await fetchFromA(BEACH, "", (input, init) =>
      network(`${input instanceof Request ? input.url : input.toString()}?size=thumb`, init),
    );
    expect(changed.status).toBe(401);
    expect(await changed.json()).toMatchObject({ code: "link_bad_signature" });
  });

  it("LNK-2: sends nothing from an album not shared, nor a hidden photo", async () => {
    expect((await fetchFromA(ELSEWHERE)).status).toBe(404);
    expect((await fetchFromA(HIDDEN)).status).toBe(404);
  });

  it("LNK-2: refuses an unsigned request", async () => {
    const answer = await network(`http://localhost:3000/api/v1/links/media/${BEACH}`);
    expect(answer.status).toBe(401);
    expect(await answer.json()).toMatchObject({ code: "link_unsigned" });
  });

  it("LNK-2: passes on a shared photo Immich has, and says when Immich is down", async () => {
    const immich = fakeImmich({ assets: [{ id: "beach", albumIds: [] }] });
    const served = await serveFakeImmich(immich.handle);
    const key = deriveKey(process.env.APP_SECRET_KEY ?? "", "immich-api-key");
    await db.immichServer.create({
      data: {
        address: served.address,
        apiKeyEncrypted: encryptSecret(key, immich.state.apiKey),
        serverVersion: "3.3.5",
      },
    });
    const asImmichs = { storage: "immich", sourceRef: "beach" } as const;
    await db.photo.updateMany({ where: { id: { in: [BEACH, HIDDEN] } }, data: asImmichs });
    try {
      const answer = await fetchFromA(BEACH);
      expect(answer.status).toBe(200);
      expect(answer.headers.get("content-type")).toBe("image/jpeg");
      await answer.body?.cancel();
      expect((await fetchFromA(HIDDEN)).status).toBe(404);
      expect(immich.state.requests.map((request) => request.path)).toEqual([
        "/assets/beach/thumbnail?size=preview",
      ]);
      immich.state.fail = { path: "/assets", status: 503 };
      const down = await fetchFromA(BEACH);
      expect(down.status).toBe(502);
      expect(down.headers.get("cache-control")).toBe("no-store");
      expect(await down.json()).toMatchObject({ code: "immich_unreachable" });
    } finally {
      await served.close();
      await db.photo.updateMany({ where: { id: BEACH }, data: { storage: "local" } });
    }
  });

  it("LNK-2: a screen at B shows A's photo from A's Immich, through both Lanterns", async () => {
    const preview = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1]);
    const thumbnail = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 2]);
    const immich = fakeImmich({ assets: [{ id: "beach", albumIds: [], preview, thumbnail }] });
    const servedImmich = await serveFakeImmich(immich.handle);
    const servedA = await serveFakeImmich((request) => network(request));
    await db.immichServer.updateMany({ data: { address: servedImmich.address } });
    await db.photo.update({
      where: { id: BEACH },
      data: { storage: "immich", sourceRef: "beach" },
    });
    const b = await db.link.update({
      where: { id: (await db.link.findFirstOrThrow({ where: { peerLinkId: sharing } })).id },
      data: { peerAddress: servedA.address },
    });
    process.env.APP_ALLOW_PRIVATE_FETCH = "127.0.0.1";
    try {
      await receiveSharedAlbum(db, b.id, {
        albumId: summerId,
        name: "Summer",
        photos: [{ id: BEACH, caption: "Beach", takenAt: null, width: 1600, height: 1200 }],
      });
      const shown = await db.photo.findFirstOrThrow({ where: { source: "linked" } });
      const view = (key: string, principal = seed.child) =>
        call(VIEW, "GET", `/api/v1/media/${key}`, { principal, params: { key } });
      for (const [key, bytes] of [
        [shown.displayKey, preview],
        [shown.thumbKey, thumbnail],
      ] as const) {
        const answer = await view(key);
        expect(answer.status).toBe(200);
        expect(answer.headers.get("content-type")).toBe("image/jpeg");
        expect(answer.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
        expect(answer.headers.get("etag")).toMatch(/^"linked-/);
        expect(new Uint8Array(await answer.arrayBuffer())).toEqual(bytes);
      }
      expect(immich.state.requests.map((request) => request.path)).toEqual([
        "/assets/beach/thumbnail?size=preview",
        "/assets/beach/thumbnail?size=thumbnail",
      ]);
      const key = shown.thumbKey;
      const stranger = await call(VIEW, "GET", `/api/v1/media/${key}`, { params: { key } });
      expect(stranger.status).toBe(401);
      expect(immich.state.requests).toHaveLength(2);

      // A's outage isn't "no such photo", and A's own word that it's no longer shared is.
      immich.state.fail = { path: "/assets", status: 503 };
      const down = await view(shown.displayKey);
      expect(down.status).toBe(502);
      expect(down.headers.get("cache-control")).toBe("no-store");
      expect(await down.json()).toMatchObject({ code: "link_unreachable" });
      await db.linkAlbumShare.deleteMany({ where: { linkId: sharing, albumId: summerId } });
      const unshared = await view(shown.displayKey);
      expect(unshared.status).toBe(404);
      expect(await unshared.json()).toMatchObject({ code: "link_not_found" });
    } finally {
      delete process.env.APP_ALLOW_PRIVATE_FETCH;
      await db.linkAlbumShare.createMany({ data: [{ linkId: sharing, albumId: summerId }] });
      await servedA.close();
      await servedImmich.close();
      await db.photo.update({ where: { id: BEACH }, data: { storage: "local" } });
    }
  });

  // Immich gives both households' screens their pictures, 8 at once.
  it("LNK-2: a link that asks for many at once leaves A's own screens their turn", async () => {
    const immich = fakeImmich({
      assets: ["beach", "elsewhere"].map((id) => ({ id, albumIds: [] })),
      stall: { path: "/assets/beach", body: false },
    });
    const served = await serveFakeImmich(immich.handle);
    await db.immichServer.updateMany({ data: { address: served.address } });
    for (const [id, sourceRef] of [
      [BEACH, "beach"],
      [ELSEWHERE, "elsewhere"],
    ] as const) {
      await db.photo.update({ where: { id }, data: { storage: "immich", sourceRef } });
    }
    const leaving = new AbortController();
    try {
      const asked = Array.from({ length: 20 }, () =>
        fetchFromA(BEACH, "", (input, init) => network(input, { ...init, signal: leaving.signal })),
      );
      await vi.waitFor(async () => {
        expect(await db.linkNonce.count({ where: { linkId: sharing } })).toBeGreaterThanOrEqual(20);
        expect(immich.state.requests).toHaveLength(6);
      });
      const key = mediaKey(ELSEWHERE, "display", "webp");
      const own = await call(VIEW, "GET", `/api/v1/media/${key}`, {
        principal: seed.child,
        params: { key },
      });
      expect(own.status).toBe(200);
      expect(immich.state.requests).toHaveLength(7);
      leaving.abort();
      await Promise.all(asked);
      // Those that left gave their places back.
      immich.state.stall = null;
      expect((await fetchFromA(BEACH)).status).toBe(200);
    } finally {
      leaving.abort();
      await served.close();
      await db.photo.updateMany({
        where: { id: { in: [BEACH, ELSEWHERE] } },
        data: { storage: "local" },
      });
    }
  });

  // An album unshared at A must stop reaching B at once. Its share stays until B has heard, and must not count (#2193).
  it("LNK-2: sends nothing from the moment the album stops being shared", async () => {
    expect((await fetchFromA(BEACH)).status).toBe(200);
    await unshareAlbum(db, seed.admin, sharing, summerId);
    expect(await db.linkAlbumShare.count({ where: { linkId: sharing } })).toBe(1);
    expect((await fetchFromA(BEACH)).status).toBe(404);
    expect((await fetchFromA(BEACH, "?size=thumb")).status).toBe(404);
  });
});
