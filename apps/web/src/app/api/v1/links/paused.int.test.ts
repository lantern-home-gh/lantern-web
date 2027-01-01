// paused.int.test.ts: linked households while the link key can't be read under this APP_SECRET_KEY (#1947).

// Making an invitation, unlinking, and unsharing are refused with 409 keys_unreadable, and nothing is deleted here, so
// the other household is never left with a link or share this side can't tell it about. Answering an invitation from
// a household whose own key is paused is `link_peer_paused`, not "can't reach". Its photos here can't be asked for.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import {
  acceptLinkInvitation,
  createLinkInvitation,
  deriveKey,
  encryptSecret,
  getDb,
  receiveSharedAlbum,
  removeLink,
  unshareAlbum,
  unshareCalendar,
} from "@app/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { GET as VIEW } from "../media/[key]/route";
import { POST as INVITE } from "./invitations/route";

vi.mock("@/server/principal", () => import("../events/test-support"));

const db = getDb();
let seed: EventSeed;
const LINK = "0190f3a0-0000-7000-8000-0000000000a1";
const ELSEWHERE = "0190f3a0-0000-7000-8000-0000000000a2";

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

describe("answering a household whose own link key is paused", () => {
  it("says so, rather than that it can't be reached", async () => {
    const { code } = await createLinkInvitation(db, seed.admin, {});
    // The inviting household's /links/accept answers as one whose key waits for its admin does.
    const paused = (() =>
      Promise.resolve(
        Response.json({ code: "keys_unreadable" }, { status: 409 }),
      )) as typeof globalThis.fetch;

    await expect(
      acceptLinkInvitation(db, seed.admin, code, { fetch: paused, address: "http://b.local" }),
    ).rejects.toMatchObject({ code: "link_peer_paused" });
    expect(await db.link.count()).toBe(0);
  });
});

describe("while this household's link key can't be read", () => {
  beforeAll(async () => {
    // A link key as a restore under another APP_SECRET_KEY leaves it, and a link made with it.
    await db.linkKey.deleteMany({});
    await db.linkKey.create({
      data: {
        publicKey: "A".repeat(43),
        privateKeyEncrypted: encryptSecret(deriveKey("another key", "link-key"), "old"),
      },
    });
    await db.link.create({
      data: {
        id: LINK,
        peerLinkId: ELSEWHERE,
        peerName: "Garcia",
        peerAddress: "https://garcia.example.com",
        peerPublicKey: "B".repeat(43),
      },
    });
  });

  it("refuses a new invitation through the route with keys_unreadable", async () => {
    const refused = await call(INVITE, "POST", "/api/v1/links/invitations", {
      principal: seed.admin,
    });

    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "keys_unreadable" });
  });

  // Nothing is sent: the request would be refused, and the address here is nobody's.
  it("says that the other household's photos can't be asked for, not that they're gone", async () => {
    await receiveSharedAlbum(db, LINK, {
      albumId: ELSEWHERE,
      name: "Summer",
      photos: [{ id: ELSEWHERE, caption: null, takenAt: null, width: null, height: null }],
    });
    const { thumbKey: key } = await db.photo.findFirstOrThrow({ where: { linkId: LINK } });
    const answer = await call(VIEW, "GET", `/api/v1/media/${key}`, {
      principal: seed.child,
      params: { key },
    });
    expect(answer.status).toBe(502);
    expect(await answer.json()).toMatchObject({ code: "link_paused" });
  });

  it("refuses unlinking and unsharing, deleting nothing", async () => {
    await expect(removeLink(db, seed.admin, LINK)).rejects.toMatchObject({
      code: "keys_unreadable",
    });
    await expect(unshareCalendar(db, seed.admin, LINK, ELSEWHERE)).rejects.toMatchObject({
      code: "keys_unreadable",
    });
    await expect(unshareAlbum(db, seed.admin, LINK, ELSEWHERE)).rejects.toMatchObject({
      code: "keys_unreadable",
    });
    expect(await db.link.count({ where: { id: LINK } })).toBe(1);
  });
});
