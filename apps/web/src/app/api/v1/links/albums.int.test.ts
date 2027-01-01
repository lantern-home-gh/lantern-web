// albums.int.test.ts: the receiving side of sharing an album between two linked households, both in one database: a
// signed push's photo list kept in a linked album, changes and a photo leaving following, and removal and unlinking.

// As in calendars.int.test.ts, requests go straight to the other side's route handlers; A's pushes are sent by hand
// here, as the sharing side's worker will send them.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { acceptLinkInvitation, getDb, removeLink, sendLinked } from "@app/core";
import { linkInvitationResponseSchema, photosResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { GET as PHOTOS } from "../photos/route";
import { POST as ACCEPT } from "./accept/route";
import { POST as PUSH } from "./albums/route";
import { POST as REMOVE } from "./albums/remove/route";
import { POST as INVITE } from "./invitations/route";
import { POST as UNLINK } from "./unlink/route";

vi.mock("@/server/principal", () => import("../events/test-support"));

const db = getDb();
let seed: EventSeed;
/** A's id for the link, the side that shares. */
let sharing = "";

const SUMMER = "0190f3a0-0000-7000-8000-00000000a100";
const BEACH = "0190f3a0-0000-7000-8000-00000000be01";
const PIER = "0190f3a0-0000-7000-8000-00000000be02";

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
  const handlers: Record<string, typeof ACCEPT> = {
    "/api/v1/links/accept": ACCEPT,
    "/api/v1/links/albums": PUSH,
    "/api/v1/links/albums/remove": REMOVE,
    "/api/v1/links/unlink": UNLINK,
  };
  const handler = handlers[new URL(request.url).pathname];
  if (handler === undefined) throw new Error(`No route for ${request.url}`);
  return handler(request, { params: Promise.resolve({}) });
};

/**
 * Sends a signed request from A to B, as A's worker will.
 *
 * @param path - The route at B.
 * @param body - The push.
 * @returns B's status.
 */
async function fromA(path: string, body: unknown): Promise<number> {
  const link = await db.link.findUniqueOrThrow({ where: { id: sharing } });
  const answer = await sendLinked(
    db,
    { address: link.peerAddress, path, linkId: link.peerLinkId, body },
    { fetch: network },
  );
  return answer.status;
}

/**
 * A push of the Summer album with the photos given.
 *
 * @param photos - Each photo's id and caption.
 * @returns The push.
 */
const summer = (photos: [string, string][]) => ({
  albumId: SUMMER,
  name: "Summer",
  photos: photos.map(([id, caption]) => ({
    id,
    caption,
    takenAt: "2032-07-01T10:00:00Z",
    width: 1600,
    height: 1200,
  })),
});

/**
 * B's live linked albums, with their photo lists by remote id.
 *
 * @returns The albums.
 */
const linkedAlbums = () =>
  db.album.findMany({
    where: { linkId: { not: null }, deletedAt: null },
    include: { linkedPhotos: { orderBy: { remoteId: "asc" } } },
  });

beforeAll(async () => {
  seed = await seedCalendar();
  const invited = await call(INVITE, "POST", "/api/v1/links/invitations", {
    principal: seed.admin,
  });
  const { code } = linkInvitationResponseSchema.parse(await invited.json());
  await acceptLinkInvitation(db, seed.admin, code, { fetch: network, address: "http://b.local" });
  // The handshake made A's row first; its peer is B, at the address B gave.
  sharing = (await db.link.findFirstOrThrow({ where: { peerAddress: "http://b.local" } })).id;
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("receiving a shared album", () => {
  // #1377: a body that isn't JSON or isn't an album was parsed inside the handler and answered 500.
  it("LNK-2: answers 422 invalid_push to a signed push that isn't JSON or isn't an album", async () => {
    for (const [path, body] of [
      ["/api/v1/links/albums", { albumId: SUMMER }],
      ["/api/v1/links/albums/remove", { albumId: "not a uuid" }],
    ] as const) {
      const link = await db.link.findUniqueOrThrow({ where: { id: sharing } });
      const answer = await sendLinked(
        db,
        { address: link.peerAddress, path, linkId: link.peerLinkId, body },
        { fetch: network },
      );
      expect(answer.status).toBe(422);
      expect(await answer.json()).toMatchObject({ code: "invalid_push" });
    }
    expect(await linkedAlbums()).toEqual([]);
  });

  it("LNK-2: refuses a push that isn't signed", async () => {
    const response = await call(PUSH, "POST", "/api/v1/links/albums", {
      body: summer([[BEACH, "Beach"]]),
    });
    expect(response.status).toBe(401);
    expect(await linkedAlbums()).toEqual([]);
  });

  it("LNK-2: keeps the photo list in a linked album named for the household, each photo ready at once", async () => {
    expect(
      await fromA(
        "/api/v1/links/albums",
        summer([
          [BEACH, "Beach"],
          [PIER, "Pier"],
        ]),
      ),
    ).toBe(204);
    const [album] = await linkedAlbums();
    expect(album?.name).toMatch(/'s Summer$/);
    expect(album?.linkedRemoteId).toBe(SUMMER);
    expect(album?.linkedPhotos.map((row) => [row.remoteId, row.caption])).toEqual([
      [BEACH, "Beach"],
      [PIER, "Pier"],
    ]);
    const library = await call(PHOTOS, "GET", "/api/v1/photos", { principal: seed.child });
    const { photos } = photosResponseSchema.parse(await library.json());
    expect(photos.map((photo) => photo.caption).sort()).toEqual(["Beach", "Pier"]);
    expect(album?.linkedPhotos[0]?.takenAt?.toISOString()).toBe("2032-07-01T10:00:00.000Z");
  });

  it("LNK-2: a later push changes a caption and drops a photo no longer listed, in the same album", async () => {
    const [before] = await linkedAlbums();
    expect(await fromA("/api/v1/links/albums", summer([[BEACH, "Beach at dusk"]]))).toBe(204);
    const [after] = await linkedAlbums();
    expect(after?.id).toBe(before?.id);
    expect(after?.linkedPhotos.map((row) => [row.remoteId, row.caption])).toEqual([
      [BEACH, "Beach at dusk"],
    ]);
  });

  it("LNK-2: an unshare removes the copy, and the same album pushed again makes a new one", async () => {
    const [before] = await linkedAlbums();
    expect(await fromA("/api/v1/links/albums/remove", { albumId: SUMMER })).toBe(204);
    expect(await linkedAlbums()).toEqual([]);
    const removed = await db.album.findUniqueOrThrow({ where: { id: before?.id ?? "" } });
    expect(removed.deletedAt).not.toBeNull();
    expect(removed.linkedRemoteId).toBeNull();
    expect(await db.linkedPhoto.count({ where: { albumId: before?.id ?? "" } })).toBe(0);
    expect(await fromA("/api/v1/links/albums", summer([[BEACH, "Beach"]]))).toBe(204);
    const [again] = await linkedAlbums();
    expect(again?.id).not.toBe(before?.id);
  });

  it("LNK-2: unlinking removes the linked albums", async () => {
    await removeLink(db, seed.admin, sharing, { fetch: network });
    expect(await linkedAlbums()).toEqual([]);
  });
});
