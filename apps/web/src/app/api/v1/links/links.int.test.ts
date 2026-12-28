// links.int.test.ts: linking two households through the API, both in one database: an invitation accepted (its
// answer lost and sent again), signed pings that stand or are refused, and unlinking, which ends both sides.

// A ping forged, replayed, or stale is refused. B's requests to A go straight to A's route handlers, as if over the network; both sides share the one database and
// its link key, so each side's row names the other's.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { acceptLinkInvitation, getDb, readInvitationCode, removeLink, sendLinked } from "@app/core";
import {
  linkInvitationResponseSchema,
  linksResponseSchema,
  nowInstant,
  readLinkCode,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { DELETE } from "./[id]/route";
import { POST as ACCEPT } from "./accept/route";
import { POST as INVITE } from "./invitations/route";
import { POST as PING } from "./ping/route";
import { GET, POST } from "./route";
import { POST as UNLINK } from "./unlink/route";

vi.mock("@/server/principal", () => import("../events/test-support"));

const db = getDb();
let seed: EventSeed;
/** The requests B's side sent, kept to send one again. */
const sent: Request[] = [];

/**
 * The network between the two sides: a request to the other household goes to its route handler.
 *
 * @param input - The address.
 * @param init - The request.
 * @returns The handler's answer.
 */
const network: typeof fetch = (input, init) => {
  const request = new Request(input, init);
  sent.push(request.clone());
  const path = new URL(request.url).pathname;
  const handler =
    path === "/api/v1/links/accept" ? ACCEPT : path === "/api/v1/links/unlink" ? UNLINK : PING;
  return handler(request, { params: Promise.resolve({}) });
};
const B = { fetch: network, address: "http://b.local" };

/**
 * This household's invitation's code, made through the route as the admin.
 *
 * @returns The code.
 */
async function invitation(): Promise<string> {
  const response = await call(INVITE, "POST", "/api/v1/links/invitations", {
    principal: seed.admin,
  });
  expect(response.status).toBe(200);
  return linkInvitationResponseSchema.parse(await response.json()).code;
}

/**
 * The two sides' rows: A's (made by the handshake) and B's (made by accepting).
 *
 * @returns Both rows.
 */
async function sides() {
  const rows = await db.link.findMany({ orderBy: { createdAt: "asc" } });
  return { a: rows[0], b: rows[1] };
}

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("/api/v1/links", () => {
  it("is for admins only, but for the handshake and the signed routes", async () => {
    const id = "0190f3a0-0000-7000-8000-0000000000aa";
    for (const [handler, method, path, params] of [
      [GET, "GET", "/api/v1/links", undefined],
      [POST, "POST", "/api/v1/links", undefined],
      [INVITE, "POST", "/api/v1/links/invitations", undefined],
      [DELETE, "DELETE", `/api/v1/links/${id}`, { id }],
    ] as const) {
      const body = { code: "lantern-link:x" };
      expect((await call(handler, method, path, { body, params })).status).toBe(401);
      for (const principal of [seed.adult, seed.child, seed.display, seed.contributor]) {
        expect((await call(handler, method, path, { body, params, principal })).status).toBe(403);
      }
    }
  });

  // #1757: a linked household keeps copies of what's shared, so an admin's PIN at the wall can't start one; reading and
  // ending links stay the admin's, there as anywhere.
  it("refuses a display to invite or link, even with an admin's PIN", async () => {
    const principal = seed.elevatedAdmin;
    const body = { code: "lantern-link:x" };
    for (const [handler, path] of [
      [POST, "/api/v1/links"],
      [INVITE, "/api/v1/links/invitations"],
    ] as const) {
      const response = await call(handler, "POST", path, { body, principal });
      expect(response.status, path).toBe(403);
    }
    expect((await call(GET, "GET", "/api/v1/links", { principal })).status).toBe(200);
  });

  it("LNK-2: an invitation accepted links both sides, each naming the other's id and key, once", async () => {
    const code = await invitation();
    expect(readInvitationCode(code)).toMatchObject({ a: "http://localhost:3000" });
    const link = await acceptLinkInvitation(db, seed.admin, code, B);
    expect(link.peerAddress).toBe("http://localhost:3000");
    expect(link.peerName).not.toBe("");
    // The code names the inviting household, as the browser reads it before linking (both sides are one here).
    expect(readLinkCode(code)?.n).toBe(link.peerName);
    expect(link).toMatchObject({
      sharedCalendarIds: [],
      sharedAlbumIds: [],
      received: { calendars: [], albums: [] },
      errorCode: null,
      relinkNeeded: false,
    });
    expect(link.lastContactAt).not.toBeNull();
    const { a, b } = await sides();
    expect(a?.peerLinkId).toBe(b?.id);
    expect(b?.peerLinkId).toBe(a?.id);
    expect(a?.peerAddress).toBe("http://b.local");
    // A code works once, and only with its own secret.
    await expect(acceptLinkInvitation(db, seed.admin, code, B)).rejects.toMatchObject({
      code: "link_invitation_invalid",
    });
    await expect(acceptLinkInvitation(db, seed.admin, "not a code", B)).rejects.toMatchObject({
      code: "invalid_code",
    });
    const listed = await call(GET, "GET", "/api/v1/links", { principal: seed.admin });
    expect(linksResponseSchema.parse(await listed.json()).links).toHaveLength(2);
  });

  // The route-level half of #944's tests: a request through a linked route, forged, replayed, and stale.
  it("LNK-2: a signed ping stands, and a replayed, forged, or stale one is refused", async () => {
    const { a } = await sides();
    const ping = (now = nowInstant()) =>
      sendLinked(
        db,
        {
          address: "http://localhost:3000",
          path: "/api/v1/links/ping",
          linkId: a?.id ?? "",
          body: {},
        },
        { fetch: network, signingClock: () => now },
      );
    await db.link.updateMany({ data: { lastContactAt: null } });
    const answer = await ping();
    expect(answer.status).toBe(200);
    // A signed request that holds is contact; the side it named records it.
    const heard = await db.link.findUniqueOrThrow({ where: { id: a?.id ?? "" } });
    expect(heard.lastContactAt).not.toBeNull();
    const again = sent.at(-1);
    if (again === undefined) throw new Error("Nothing sent");
    const replayed = await PING(again, { params: Promise.resolve({}) });
    expect(replayed.status).toBe(401);
    expect(await replayed.json()).toMatchObject({ code: "link_replayed" });
    const forged = new Request(again.url, {
      method: "POST",
      headers: again.headers,
      body: '{"changed":true}',
    });
    const refused = await PING(forged, { params: Promise.resolve({}) });
    expect(await refused.json()).toMatchObject({ code: "link_bad_signature" });
    const stale = await ping(nowInstant().subtract({ minutes: 10 }));
    expect(stale.status).toBe(401);
    expect(await stale.json()).toMatchObject({ code: "link_stale" });
  });

  it("LNK-2: unlinking one side tells the other, which ends its side too", async () => {
    const { b } = await sides();
    expect(await removeLink(db, seed.admin, b?.id ?? "", { fetch: network })).toBe(true);
    expect(await db.link.count()).toBe(0);
    const audits = await db.auditLog.findMany({ where: { action: { startsWith: "link." } } });
    expect(audits.map((entry) => entry.action).sort()).toEqual([
      "link.accept",
      "link.accept",
      "link.invite",
      "link.remove",
    ]);
  });

  // #1377: the inviting side kept the link and spent the invitation before answering, so a lost answer left it with a
  // link the accepting side never had, and the accepting side couldn't try again.
  it("LNK-2: a handshake whose answer was lost is sent again, and answered with the link it made", async () => {
    const code = await invitation();
    let drop = true;
    const lossy: typeof fetch = async (input, init) => {
      const answer = await network(input, init);
      if (!drop) return answer;
      drop = false;
      await answer.body?.cancel();
      throw new TypeError("The connection dropped.");
    };
    const link = await acceptLinkInvitation(db, seed.admin, code, { ...B, fetch: lossy });
    expect(drop).toBe(false);
    expect(await db.link.count()).toBe(2);
    const b = await db.link.findUniqueOrThrow({ where: { id: link.id } });
    const a = await db.link.findUniqueOrThrow({ where: { id: b.peerLinkId } });
    expect(a.peerLinkId).toBe(b.id);

    // The same handshake once more is answered alike; another link id on the used invitation is refused.
    const handshake: unknown = await sent.at(-1)?.clone().json();
    const accept = (body: unknown) =>
      ACCEPT(
        new Request("http://localhost:3000/api/v1/links/accept", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({}) },
      );
    const again = await accept(handshake);
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ linkId: a.id });
    const other = await accept({
      ...(handshake as object),
      linkId: "0190f3a0-0000-7000-8000-0000000000cc",
    });
    expect(other.status).toBe(401);
    expect(await db.link.count()).toBe(2);
  });
});
