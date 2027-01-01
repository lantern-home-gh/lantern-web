// media.int.test.ts: GET /api/v1/links/media/:id, the sharing side of a linked household's photo fetch, both sides in
// one database: the display rendition of a photo in an album shared with the link, signed, and nothing else.

// As in albums-sharing.int.test.ts, B's requests go straight to A's route handlers. 404 for a photo in an album not
// shared, a hidden one, or one whose album stopped being shared; 401 for an unsigned request.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import {
  acceptLinkInvitation,
  deriveKey,
  encryptSecret,
  fetchLinked,
  getDb,
  shareAlbum,
  writePhotoFiles,
} from "@app/core";
import { linkInvitationResponseSchema, mediaKey } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  fakeImmich,
  serveFakeImmich,
} from "../../../../../../../packages/core/src/integrations/immich/test-support";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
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
    { key: thumb, bytes: BYTES },
  ]);
  return id;
}

/**
 * B fetches a photo from A, signed, as B's worker will.
 *
 * @param id - The photo.
 * @returns A's answer.
 */
async function fetchFromA(id: string): Promise<Response> {
  // B's row: its peer is A, which knows the link by A's own id.
  const link = await db.link.findFirstOrThrow({ where: { peerLinkId: sharing } });
  return fetchLinked(
    db,
    { address: link.peerAddress, path: `/api/v1/links/media/${id}`, linkId: link.peerLinkId },
    { fetch: network },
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

  // An album unshared at A must stop reaching B at once, even before B hears of it.
  it("LNK-2: sends nothing once the album stops being shared", async () => {
    await db.linkAlbumShare.deleteMany({ where: { linkId: sharing, albumId: summerId } });
    expect((await fetchFromA(BEACH)).status).toBe(404);
  });
});
