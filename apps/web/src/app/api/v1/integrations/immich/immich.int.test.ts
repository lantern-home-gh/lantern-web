// immich.int.test.ts: connecting Immich through the API, against the fake Immich served on 127.0.0.1: admins only, a
// good and a bad key, a new address with the stored key, the status, and disconnecting.

// The key must never leave the server: every response and notice in this file is kept and checked for it at the end,
// and so are the audit log and the stored row. The stored key goes only to its own origin: a second fake on another
// port stands for a server an attacker chose.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { deriveKey, encryptSecret, getDb } from "@app/core";
import { immichConnectionResponseSchema, integrationsStatusSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  fakeImmich,
  serveFakeImmich,
  type ServedFake,
} from "../../../../../../../../packages/core/src/integrations/immich/test-support";
import { call, noticeNumber, seedCalendar, type EventSeed } from "../../events/test-support";
import { GET as STATUS } from "../status/route";
import { DELETE, GET, PATCH, PUT } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

const KEY = "immich-secret-key-7f3a";
const CAMPING = "0b6a3c8e-2f0d-4c1a-9a51-6f1e2d3c4b5a";

const db = getDb();
const immich = fakeImmich({ apiKey: KEY, albums: [{ id: CAMPING, name: "Camping trip" }] });
/** Another server, which a keyless PUT must never send the stored key to. */
const elsewhere = fakeImmich({ apiKey: KEY });
let served: ServedFake;
let servedElsewhere: ServedFake;
let seed: EventSeed;
/** Every response body in the file, checked for the key at the end. */
const bodies: string[] = [];

/**
 * Calls a route as an admin, keeping the response's body.
 *
 * @param handler - The route.
 * @param method - Its method.
 * @param body - Sent as JSON.
 * @returns The status and the parsed body (null for none).
 */
async function asAdmin(
  handler: Parameters<typeof call>[0],
  method: string,
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  const response = await call(handler, method, "/api/v1/integrations/immich", {
    principal: seed.admin,
    body,
  });
  const text = await response.text();
  bodies.push(text);
  return { status: response.status, json: text === "" ? null : (JSON.parse(text) as unknown) };
}

/**
 * The status page's Immich entry, keeping the response's body.
 *
 * @returns The entry.
 */
async function immichStatus() {
  const response = await call(STATUS, "GET", "/api/v1/integrations/status", {
    principal: seed.admin,
  });
  const text = await response.text();
  bodies.push(text);
  return integrationsStatusSchema.parse(JSON.parse(text)).immich;
}

beforeAll(async () => {
  served = await serveFakeImmich(immich.handle);
  servedElsewhere = await serveFakeImmich(elsewhere.handle);
  seed = await seedCalendar();
});

afterAll(async () => {
  await served.close();
  await servedElsewhere.close();
  await seed.listener.stop();
  await db.$disconnect();
});

describe("/api/v1/integrations/immich", () => {
  it("is for admins only", async () => {
    // One body for both writes, each reading its own fields.
    const body = { address: served.address, apiKey: KEY, videos: true };
    for (const [handler, method] of [
      [GET, "GET"],
      [PUT, "PUT"],
      [PATCH, "PATCH"],
      [DELETE, "DELETE"],
    ] as const) {
      expect((await call(handler, method, "/api/v1/integrations/immich", { body })).status).toBe(
        401,
      );
      for (const principal of [seed.adult, seed.child, seed.display, seed.contributor]) {
        const response = await call(handler, method, "/api/v1/integrations/immich", {
          body,
          principal,
        });
        expect(response.status).toBe(403);
      }
    }
    expect(immich.state.requests).toEqual([]);
  });

  it("PHO-1: refuses a bad key, an old server, a wrong address, or no key, and saves nothing", async () => {
    const wrongKey = await asAdmin(PUT, "PUT", { address: served.address, apiKey: "not-it" });
    expect(wrongKey).toMatchObject({ status: 422, json: { code: "immich_unauthorized" } });
    immich.state.version = { major: 1, minor: 135, patch: 3 };
    const old = await asAdmin(PUT, "PUT", { address: served.address, apiKey: KEY });
    expect(old).toMatchObject({ status: 422, json: { code: "immich_unsupported" } });
    immich.state.version = { major: 3, minor: 3, patch: 5 };
    // An address that isn't Immich's, which the form words as one to check (#2100).
    immich.state.fail = { path: "/", status: 404 };
    const wrongAddress = await asAdmin(PUT, "PUT", { address: served.address, apiKey: KEY });
    expect(wrongAddress).toMatchObject({ status: 422, json: { code: "immich_bad_response" } });
    immich.state.fail = null;
    // A key that lists albums but may not show a picture, whether or not there is one to ask for.
    immich.state.lacks = ["asset.view"];
    const blind = { status: 422, json: { code: "immich_unauthorized" } };
    expect(await asAdmin(PUT, "PUT", { address: served.address, apiKey: KEY })).toMatchObject(
      blind,
    );
    immich.state.assets = [{ id: "cover", albumIds: [CAMPING] }];
    expect(await asAdmin(PUT, "PUT", { address: served.address, apiKey: KEY })).toMatchObject(
      blind,
    );
    expect(immich.state.requests.at(-1)?.path).toBe("/assets/cover/thumbnail?size=thumbnail");
    immich.state.lacks = [];
    // A cover that comes back as anything but a picture.
    immich.state.assets = [
      { id: "cover", albumIds: [CAMPING], thumbnail: new TextEncoder().encode("<html>") },
    ];
    const odd = await asAdmin(PUT, "PUT", { address: served.address, apiKey: KEY });
    expect(odd).toMatchObject({ status: 422, json: { code: "immich_bad_response" } });
    immich.state.assets = [];
    const keyless = await asAdmin(PUT, "PUT", { address: served.address });
    expect(keyless).toMatchObject({ status: 422, json: { code: "api_key_required" } });
    const notHttp = await asAdmin(PUT, "PUT", { address: "ftp://immich.local", apiKey: KEY });
    expect(notHttp).toMatchObject({ status: 400, json: { code: "validation" } });
    // A credential in the address would be shown and exported with it.
    const withUser = served.address.replace("http://", "http://family:hunter2@");
    const credentials = await asAdmin(PUT, "PUT", { address: withUser, apiKey: KEY });
    expect(credentials).toMatchObject({ status: 400, json: { code: "validation" } });
    expect(await asAdmin(GET, "GET")).toEqual({ status: 200, json: { connection: null } });
    expect(await db.immichServer.count()).toBe(0);
    expect(await immichStatus()).toBeNull();
  });

  it("PHO-1: connects with a good key, stored encrypted, and keeps it when only the address changes", async () => {
    const before = seed.notices.length;
    const connected = await asAdmin(PUT, "PUT", { address: `${served.address}/api/`, apiKey: KEY });
    expect(connected.status).toBe(200);
    expect(immichConnectionResponseSchema.parse(connected.json).connection).toEqual({
      address: `${served.address}/api`,
      version: "3.3.5",
      lastSyncedAt: null,
      errorCode: null,
      // Connecting makes the first sync due at once (#688's Sync now shows it as syncing).
      syncing: true,
      videos: false,
      skippedVideos: 0,
      uploadsAlbumId: null,
    });
    const row = await db.immichServer.findFirstOrThrow();
    expect(row.apiKeyEncrypted).toMatch(/^v1\./);
    expect(row.apiKeyEncrypted).not.toContain(KEY);
    // The version needs no key; the albums are what test it. The one album is empty, so the picture asked for is one
    // that doesn't exist, which Immich answers as not found to a key that may show pictures.
    expect(immich.state.requests.slice(-3)).toMatchObject([
      { path: "/server/version", keyed: false },
      { path: "/albums", keyed: true },
      {
        path: expect.stringMatching(
          /^\/assets\/[0-9a-f-]{36}\/thumbnail\?size=thumbnail$/,
        ) as string,
        keyed: true,
      },
    ]);

    // Without a key, the stored one is tested against the new address and kept. Immich has yet to make the album's cover,
    // which says nothing against the key.
    immich.state.assets = [{ id: "cover", albumIds: [CAMPING], hasPreview: false }];
    const moved = await asAdmin(PUT, "PUT", { address: served.address });
    expect(immichConnectionResponseSchema.parse(moved.json).connection?.address).toBe(
      served.address,
    );
    expect(immich.state.requests.at(-1)).toMatchObject({
      path: "/assets/cover/thumbnail?size=thumbnail",
      keyed: true,
    });
    expect(await db.immichServer.count()).toBe(1);
    expect(immichConnectionResponseSchema.parse((await asAdmin(GET, "GET")).json)).toEqual(
      moved.json,
    );
    expect((await noticeNumber(seed, before + 2)).entities).toEqual(["immich"]);

    // One cover whose file Immich lost, which 2.0 answers with a 500, doesn't keep a good key out.
    const { albums, assets } = immich.state;
    immich.state.albums = [{ id: "broken", name: "Broken" }, ...albums];
    immich.state.assets = [
      { id: "lost", albumIds: ["broken"] },
      { id: "cover", albumIds: [CAMPING] },
    ];
    immich.state.fail = { path: "/assets/lost", status: 500 };
    expect((await asAdmin(PUT, "PUT", { address: served.address })).status).toBe(200);
    expect(immich.state.requests.at(-1)?.path).toBe("/assets/cover/thumbnail?size=thumbnail");
    Object.assign(immich.state, { albums, assets, fail: null });
  });

  it("PHO-1: never sends the stored key to another origin", async () => {
    const before = await db.immichServer.findFirstOrThrow();
    // Another port, and the same server over HTTPS, are other origins: the key must be entered again.
    for (const address of [servedElsewhere.address, served.address.replace("http:", "https:")]) {
      const moved = await asAdmin(PUT, "PUT", { address });
      expect(moved).toMatchObject({ status: 422, json: { code: "api_key_required" } });
    }
    expect(elsewhere.state.requests).toEqual([]);
    expect(await db.immichServer.findFirstOrThrow()).toEqual(before);
  });

  it("PHO-1: asks for the key again once it can't be decrypted, after a new APP_SECRET_KEY", async () => {
    const other = deriveKey("fedcba9876543210fedcba9876543210", "immich-api-key");
    await db.immichServer.updateMany({ data: { apiKeyEncrypted: encryptSecret(other, KEY) } });
    const requests = immich.state.requests.length;
    const keyless = await asAdmin(PUT, "PUT", { address: served.address });
    expect(keyless).toMatchObject({ status: 422, json: { code: "api_key_required" } });
    expect(immich.state.requests).toHaveLength(requests);
  });

  it("OPS-3: the status lists Immich with its linked albums, last sync, and error", async () => {
    await db.album.create({ data: { name: "Camping trip", immichAlbumId: CAMPING } });
    await db.album.create({ data: { name: "Made in Lantern" } });
    await db.immichServer.updateMany({ data: { errorCode: "immich_unreachable" } });
    expect(await immichStatus()).toMatchObject({
      address: served.address,
      albums: 1,
      lastSyncedAt: null,
      errorCode: "immich_unreachable",
    });
  });

  it("PHO-7: an admin turns Short videos on and off, which brings the next sync forward", async () => {
    expect(await asAdmin(GET, "GET")).toMatchObject({
      json: { connection: { videos: false, skippedVideos: 0 } },
    });
    for (const videos of [true, false]) {
      const before = seed.notices.length;
      const { status, json } = await asAdmin(PATCH, "PATCH", { videos });
      expect(status).toBe(200);
      expect(immichConnectionResponseSchema.parse(json).connection).toMatchObject({
        videos,
        syncing: true,
      });
      expect((await noticeNumber(seed, before + 1)).entities).toEqual(["immich"]);
    }
    expect((await asAdmin(PATCH, "PATCH", { videos: "yes" })).status).toBe(400);
  });

  it("PHO-1: disconnecting deletes the key and unlinks every album, repeatably", async () => {
    const before = seed.notices.length;
    expect((await asAdmin(DELETE, "DELETE")).status).toBe(204);
    expect((await noticeNumber(seed, before + 1)).entities).toEqual(["immich", "album", "photo"]);
    expect((await asAdmin(DELETE, "DELETE")).status).toBe(204);
    expect(await db.immichServer.count()).toBe(0);
    const albums = await db.album.findMany({ orderBy: { name: "asc" } });
    expect(albums.map((album) => [album.name, album.deletedAt !== null])).toEqual([
      ["Camping trip", true],
      ["Made in Lantern", false],
    ]);
    expect(await asAdmin(GET, "GET")).toEqual({ status: 200, json: { connection: null } });
    expect(await immichStatus()).toBeNull();
    expect((await asAdmin(PATCH, "PATCH", { videos: true })).status).toBe(404);
  });

  it("PHO-1: the key is in no response, notice, or audit entry", async () => {
    expect(bodies.length).toBeGreaterThan(8);
    for (const body of bodies) expect(body).not.toContain(KEY);
    expect(seed.notices.some((notice) => notice.entities.includes("immich"))).toBe(true);
    expect(JSON.stringify(seed.notices)).not.toContain(KEY);
    const audits = await db.auditLog.findMany({ where: { action: { startsWith: "immich." } } });
    expect(audits.map((entry) => entry.action).sort()).toEqual([
      "immich.connect",
      "immich.connect",
      "immich.connect",
      "immich.disconnect",
      "immich.videos",
      "immich.videos",
    ]);
    expect(JSON.stringify(audits)).not.toContain(KEY);
  });
});
