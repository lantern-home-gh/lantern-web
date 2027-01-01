// albums-sharing.int.test.ts: the sharing side of an album between two linked households, both in one database: an
// admin's choice, the photo list pushed by the worker, changes following, and unsharing, unchoosing, and unlinking.

// As in calendars.int.test.ts, B's requests to A, and A's pushes to B, go straight to the other side's route handlers.
// The photos themselves are asked for in media.int.test.ts.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import {
  acceptLinkInvitation,
  getDb,
  listLinks,
  removeLink,
  sendDueAlbumShares,
  shareAlbum,
  unlinkImmichAlbum,
  unshareAlbum,
} from "@app/core";
import { linkInvitationResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, settleNotices, type EventSeed } from "../events/test-support";
import { PUT as SHARE } from "./[id]/albums/[albumId]/route";
import { POST as ACCEPT } from "./accept/route";
import { POST as PUSH } from "./albums/route";
import { POST as REMOVE } from "./albums/remove/route";
import { POST as INVITE } from "./invitations/route";
import { POST as UNLINK } from "./unlink/route";

vi.mock("@/server/principal", () => import("../events/test-support"));

const db = getDb();
let seed: EventSeed;
let summerId = "";
/** A's id for the link, the side that shares. */
let sharing = "";

const BEACH = "0190f3a0-0000-7000-8000-00000000be01";
const PIER = "0190f3a0-0000-7000-8000-00000000be02";
const LEAVES = "0190f3a0-0000-7000-8000-00000000be03";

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
 * A ready Immich photo at A.
 *
 * @param id - Its id.
 * @param caption - Its caption.
 * @returns Its id.
 */
async function photo(id: string, caption: string): Promise<string> {
  await db.photo.create({
    data: {
      id,
      displayKey: `${id}/display`,
      thumbKey: `${id}/thumb`,
      source: "immich",
      caption,
      takenAt: new Date("2032-07-01T10:00:00Z"),
      width: 1600,
      height: 1200,
    },
  });
  return id;
}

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

/**
 * An Immich album at A holding one photo, shared with B.
 *
 * @param name - Its name.
 * @param immichAlbumId - Immich's id for it.
 * @param photoId - Its photo's id.
 * @returns The album's id.
 */
async function sharedAlbum(name: string, immichAlbumId: string, photoId: string): Promise<string> {
  const { id } = await db.album.create({
    data: { name, immichAlbumId, photos: { create: [{ photoId: await photo(photoId, name) }] } },
  });
  await shareAlbum(db, seed.admin, sharing, id);
  return id;
}

/**
 * A refusal in Lantern's own words.
 *
 * @param status - Its status.
 * @param code - Its code.
 * @returns The answer.
 */
const problem = (status: number, code: string) =>
  Response.json({ type: "about:blank", title: "Refused", status, code }, { status });

/**
 * How many live copies B keeps of one of A's albums.
 *
 * @param albumId - A's id for the album.
 * @returns The count.
 */
const copies = (albumId: string) =>
  db.album.count({ where: { linkedRemoteId: albumId, deletedAt: null } });

beforeAll(async () => {
  seed = await seedCalendar();
  summerId = (
    await db.album.create({
      data: {
        name: "Summer",
        immichAlbumId: "0190f3a0-0000-7000-8000-00000000a100",
        photos: {
          create: [
            { photoId: await photo(BEACH, "Beach") },
            { photoId: await photo(PIER, "Pier") },
          ],
        },
      },
    })
  ).id;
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

describe("sharing an album with a linked household", () => {
  it("LNK-2: shares only an Immich album, and only for admins", async () => {
    const local = await db.album.create({ data: { name: "Not from Immich" } });
    await expect(shareAlbum(db, seed.admin, sharing, local.id)).rejects.toMatchObject({
      code: "not_shareable",
    });
    const path = `/api/v1/links/${sharing}/albums/${summerId}`;
    const asChild = await call(SHARE, "PUT", path, {
      principal: seed.child,
      params: { id: sharing, albumId: summerId },
    });
    expect(asChild.status).toBe(403);
    // #1757: nor a display, even with an admin's PIN.
    const asDisplay = await call(SHARE, "PUT", path, {
      principal: seed.elevatedAdmin,
      params: { id: sharing, albumId: summerId },
    });
    expect(asDisplay.status).toBe(403);
    const unknown = await call(SHARE, "PUT", path, {
      principal: seed.admin,
      params: { id: "0190f3a0-0000-7000-8000-0000000000f0", albumId: summerId },
    });
    expect(unknown.status).toBe(404);
  });

  it("LNK-2: pushes the photo list, kept in a linked album named for the household, and nothing when unchanged", async () => {
    await shareAlbum(db, seed.admin, sharing, summerId);
    // Repeatable.
    await shareAlbum(db, seed.admin, sharing, summerId);
    expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    const [summer] = await linkedAlbums();
    expect(summer?.name).toMatch(/'s Summer$/);
    expect(summer?.linkedRemoteId).toBe(summerId);
    expect(summer?.linkedPhotos.map((row) => [row.remoteId, row.caption])).toEqual([
      [BEACH, "Beach"],
      [PIER, "Pier"],
    ]);
    expect(summer?.linkedPhotos[0]?.takenAt?.toISOString()).toBe("2032-07-01T10:00:00.000Z");
    expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 0, failed: 0 });
  });

  // A photo leaving an album leaves no timestamp behind, so the push goes by the list's hash.
  it("LNK-2: a changed caption and a photo leaving go at the next minute", async () => {
    await db.photo.update({ where: { id: BEACH }, data: { caption: "Beach at dusk" } });
    await db.albumPhoto.deleteMany({ where: { albumId: summerId, photoId: PIER } });
    expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    const [summer] = await linkedAlbums();
    expect(summer?.linkedPhotos.map((row) => [row.remoteId, row.caption])).toEqual([
      [BEACH, "Beach at dusk"],
    ]);
  });

  it("LNK-2: unsharing removes the copy, and sharing again makes a new one", async () => {
    const [before] = await linkedAlbums();
    await unshareAlbum(db, seed.admin, sharing, summerId);
    // Repeatable.
    await unshareAlbum(db, seed.admin, sharing, summerId);
    expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    expect(await linkedAlbums()).toEqual([]);
    const removed = await db.album.findUniqueOrThrow({ where: { id: before?.id ?? "" } });
    expect(removed.deletedAt).not.toBeNull();
    expect(removed.linkedRemoteId).toBeNull();
    await shareAlbum(db, seed.admin, sharing, summerId);
    expect(await sendDueAlbumShares(db, { fetch: network })).toMatchObject({ sent: 1 });
    const [again] = await linkedAlbums();
    expect(again?.id).not.toBe(before?.id);
  });

  // An album no longer chosen is deleted softly, the worker skipped it, and the purge later took the share without a
  // word to B, which kept the copies.
  it("LNK-2: unchoosing a shared album removes the copy", async () => {
    const immichId = "0190f3a0-0000-7000-8000-00000000a200";
    const autumnId = await sharedAlbum("Autumn", immichId, LEAVES);
    expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    expect(await copies(autumnId)).toBe(1);

    await unlinkImmichAlbum(db, seed.admin, immichId);
    expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    expect(await copies(autumnId)).toBe(0);
    expect(await db.linkedPhoto.count({ where: { remoteId: LEAVES } })).toBe(0);
    expect(await db.linkAlbumShare.count({ where: { albumId: autumnId } })).toBe(0);
    expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 0, failed: 0 });
  });

  // Nothing is sent from the unshare itself, so its removal can't reach B before a push already on its way, which would
  // then make a new linked album there. One whose turn comes after it was stopped isn't pushed at all.
  it("LNK-2: unsharing while a push is on its way leaves no copy", async () => {
    const first = await sharedAlbum(
      "Winter",
      "0190f3a0-0000-7000-8000-00000000a300",
      "0190f3a0-0000-7000-8000-00000000be30",
    );
    const second = await sharedAlbum(
      "Spring",
      "0190f3a0-0000-7000-8000-00000000a400",
      "0190f3a0-0000-7000-8000-00000000be40",
    );
    let pushes = 0;
    const racing: typeof fetch = async (input, init) => {
      if (new URL(new Request(input).url).pathname === "/api/v1/links/albums") {
        pushes += 1;
        await unshareAlbum(db, seed.admin, sharing, first);
        await unshareAlbum(db, seed.admin, sharing, second);
      }
      return network(input, init);
    };
    expect(await sendDueAlbumShares(db, { fetch: racing })).toEqual({ sent: 2, failed: 0 });
    expect(pushes).toBe(1);
    expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    expect([await copies(first), await copies(second)]).toEqual([0, 0]);
    expect(await db.linkAlbumShare.count({ where: { albumId: { in: [first, second] } } })).toBe(0);
  });

  // The removal was sent once and lost while B was off, so B kept its copy for good (#2193).
  it("LNK-2: unsharing while the other household is down is told to it once it's back", async () => {
    const id = await sharedAlbum(
      "Ski trip",
      "0190f3a0-0000-7000-8000-00000000a500",
      "0190f3a0-0000-7000-8000-00000000be50",
    );
    expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    const shared = async () =>
      (await listLinks(db, seed.admin)).find((link) => link.id === sharing)?.sharedAlbumIds;
    expect(await shared()).toContain(id);

    await unshareAlbum(db, seed.admin, sharing, id);
    expect(await shared()).not.toContain(id);
    const down: typeof fetch = () => Promise.reject(new TypeError("unreachable"));
    expect(await sendDueAlbumShares(db, { fetch: down })).toEqual({ sent: 0, failed: 1 });
    expect(await shared()).not.toContain(id);
    // Not before its wait is over.
    expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 0, failed: 0 });
    expect(await copies(id)).toBe(1);
    const due = () =>
      db.linkAlbumShare.updateMany({ where: { albumId: id }, data: { nextSendAt: new Date(0) } });
    await due();
    expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    expect(await copies(id)).toBe(0);
    expect(await db.linkAlbumShare.count({ where: { albumId: id } })).toBe(0);
  });

  it("LNK-2: sharing again before the other household has heard keeps it shared", async () => {
    const id = await sharedAlbum(
      "Ski club",
      "0190f3a0-0000-7000-8000-00000000a600",
      "0190f3a0-0000-7000-8000-00000000be60",
    );
    const copy = () =>
      db.album.findFirst({ where: { linkedRemoteId: id, deletedAt: null }, select: { id: true } });
    await sendDueAlbumShares(db, { fetch: network });
    const before = await copy();
    expect(before).not.toBeNull();
    const down: typeof fetch = () => Promise.reject(new TypeError("unreachable"));
    await unshareAlbum(db, seed.admin, sharing, id);
    await sendDueAlbumShares(db, { fetch: down });
    await shareAlbum(db, seed.admin, sharing, id);
    expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    // Never removed there: the same copy, pushed again.
    expect(await copy()).toEqual(before);

    // Shared again while the removal is on its way: that ends first, and the next push makes the copy again.
    await unshareAlbum(db, seed.admin, sharing, id);
    const racing: typeof fetch = async (input, init) => {
      await shareAlbum(db, seed.admin, sharing, id);
      return network(input, init);
    };
    expect(await sendDueAlbumShares(db, { fetch: racing })).toEqual({ sent: 1, failed: 0 });
    expect(await copy()).toBeNull();
    expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    expect(await copy()).not.toBeNull();
    await unshareAlbum(db, seed.admin, sharing, id);
    await sendDueAlbumShares(db, { fetch: network });
    expect(await copies(id)).toBe(0);
  });

  // B may have unlinked while A was off. Only its Lantern's own word ends the trying: a proxy in front of a stopped one,
  // or a version from before albums, answers 404 as well.
  it("LNK-2: a removal is tried until the other household's Lantern takes it or has no such link", async () => {
    const answers: [() => Response, boolean][] = [
      [() => new Response("<h1>Not found</h1>", { status: 404 }), false],
      [() => problem(403, "not_in_plan"), false],
      [() => problem(401, "link_bad_signature"), false],
      [() => problem(401, "link_unknown"), true],
      [() => problem(404, "not_found"), true],
      // A version from before #2193 takes the same body, and answers as this one does.
      [() => new Response(null, { status: 204 }), true],
    ];
    const id = await sharedAlbum(
      "Lake",
      "0190f3a0-0000-7000-8000-00000000a700",
      "0190f3a0-0000-7000-8000-00000000be70",
    );
    for (const [answer, over] of answers) {
      await shareAlbum(db, seed.admin, sharing, id);
      await unshareAlbum(db, seed.admin, sharing, id);
      const bodies: unknown[] = [];
      const answering: typeof fetch = async (input, init) => {
        bodies.push(await new Request(input, init).json());
        return answer();
      };
      expect(await sendDueAlbumShares(db, { fetch: answering })).toEqual(
        over ? { sent: 1, failed: 0 } : { sent: 0, failed: 1 },
      );
      expect(bodies).toEqual([{ albumId: id }]);
      expect(await db.linkAlbumShare.count({ where: { albumId: id } })).toBe(over ? 0 : 1);
    }
  });

  // B moved to the free plan, which refuses pushes. Refusing the removal too kept A asking, and saying it can't reach B,
  // for as long as the two were linked.
  it("LNK-2: a household on the free plan still hears that an album stopped", async () => {
    const id = await sharedAlbum(
      "Harbour",
      "0190f3a0-0000-7000-8000-00000000a800",
      "0190f3a0-0000-7000-8000-00000000be80",
    );
    await sendDueAlbumShares(db, { fetch: network });
    expect(await copies(id)).toBe(1);
    vi.stubEnv("APP_PLAN", "free");
    try {
      await db.linkAlbumShare.updateMany({
        where: { albumId: id },
        data: { nextSendAt: new Date(0) },
      });
      expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 0, failed: 1 });
      await unshareAlbum(db, seed.admin, sharing, id);
      expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(await copies(id)).toBe(0);
    expect(await db.linkAlbumShare.count({ where: { albumId: id } })).toBe(0);
  });

  // Settings shows each link's shares both ways, and whether the other household is answering; the senders wrote the
  // error and the last contact with no notice, so the screen missed both until a refetch (#1343).
  it("LNK-2: a link shows what it shares and receives, when it was last heard from, and a failing push, announced", async () => {
    const views = await listLinks(db, seed.admin);
    const a = views.find((link) => link.id === sharing);
    const b = views.find((link) => link.id !== sharing);
    expect(a?.sharedAlbumIds).toEqual([summerId]);
    expect(a?.received.albums).toEqual([]);
    expect(b?.received.albums.map((album) => album.name)).toEqual([
      expect.stringMatching(/'s Summer$/),
    ]);
    expect(a?.lastContactAt).not.toBeNull();
    expect(a?.errorCode).toBeNull();

    const linkNotices = () =>
      seed.notices.filter(
        (notice) => notice.entities.includes("link") && notice.ids?.includes(sharing) === true,
      ).length;
    await settleNotices(seed);
    const before = linkNotices();
    await db.linkAlbumShare.updateMany({ data: { nextSendAt: new Date(0) } });
    const down: typeof fetch = () => Promise.reject(new TypeError("unreachable"));
    expect(await sendDueAlbumShares(db, { fetch: down })).toEqual({ sent: 0, failed: 1 });
    const failing = (await listLinks(db, seed.admin)).find((link) => link.id === sharing);
    expect(failing?.errorCode).toBe("link_unreachable");
    await settleNotices(seed);
    expect(linkNotices()).toBe(before + 1);

    // Failing again changes nothing Settings shows, so it stays quiet; getting through announces the link again.
    await db.linkAlbumShare.updateMany({ data: { nextSendAt: new Date(0) } });
    expect(await sendDueAlbumShares(db, { fetch: down })).toEqual({ sent: 0, failed: 1 });
    await settleNotices(seed);
    expect(linkNotices()).toBe(before + 1);
    await db.linkAlbumShare.updateMany({ data: { nextSendAt: new Date(0) } });
    expect(await sendDueAlbumShares(db, { fetch: network })).toEqual({ sent: 1, failed: 0 });
    await settleNotices(seed);
    expect(linkNotices()).toBe(before + 2);
    const healthy = (await listLinks(db, seed.admin)).find((link) => link.id === sharing);
    expect(healthy?.errorCode).toBeNull();
  });

  it("LNK-2: unlinking removes the linked albums on both sides, and a removal still to be sent", async () => {
    await unshareAlbum(db, seed.admin, sharing, summerId);
    // Unlinked while the removal was on its way, which the run must get over.
    const racing: typeof fetch = async (input, init) => {
      await removeLink(db, seed.admin, sharing, { fetch: network });
      return network(input, init);
    };
    expect(await sendDueAlbumShares(db, { fetch: racing })).toEqual({ sent: 1, failed: 0 });
    expect(await linkedAlbums()).toEqual([]);
    expect(await db.linkAlbumShare.count()).toBe(0);
  });
});
