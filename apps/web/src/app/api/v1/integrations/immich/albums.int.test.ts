// albums.int.test.ts: choosing Immich albums through the API, against the fake Immich served on 127.0.0.1: admins
// only, listing, linking and unlinking, reviving, names that differ only in case, and an album gone from Immich.

// The key must never leave the server: every response in this file is kept and checked for it at the end, and so are
// the audit log and the stored row.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { immichAlbumChoiceSchema, immichAlbumsResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  fakeImmich,
  serveFakeImmich,
  type ServedFake,
} from "../../../../../../../../packages/core/src/integrations/immich/test-support";
import { call, seedHousehold, type Seed } from "../../members/test-support";
import { DELETE as UNLINK, PUT as LINK } from "./albums/[id]/route";
import { GET as ALBUMS } from "./albums/route";
import { PUT } from "./route";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const KEY = "immich-secret-key-7f3a";
const CAMPING = "0b6a3c8e-2f0d-4c1a-9a51-6f1e2d3c4b5a";
const BEACH = "1c7b4d9f-3a1e-4d2b-8b62-7a2f3e4d5c6b";
const SECOND_BEACH = "2d8c5e0a-4b2f-4e3c-9c73-8b3f4e5d6c7d";
const NOWHERE = "3e9d6f1b-5c3a-4f4d-8d84-9c4a5f6e7d8e";

const db = getDb();
const immich = fakeImmich({
  apiKey: KEY,
  albums: [
    { id: CAMPING, name: "Camping trip" },
    { id: BEACH, name: "Beach" },
    { id: SECOND_BEACH, name: "beach" },
  ],
  assets: [{ id: "pic", albumIds: [CAMPING] }],
});
let served: ServedFake;
let seed: Seed;
/** Every response body in the file, checked for the key at the end. */
const bodies: string[] = [];

/**
 * Calls a route as an admin, keeping the response's body.
 *
 * @param handler - The route.
 * @param method - Its method.
 * @param options - The body and the path's params.
 * @param options.body - Sent as JSON.
 * @param options.params - The Immich album's id.
 * @returns The status and the parsed body (null for none).
 */
async function asAdmin(
  handler: Parameters<typeof call>[0],
  method: string,
  options: { body?: unknown; params?: Record<string, string> } = {},
): Promise<{ status: number; json: unknown }> {
  const response = await call(handler, method, "/api/v1/integrations/immich", {
    principal: seed.admin,
    ...options,
  });
  const text = await response.text();
  bodies.push(text);
  return { status: response.status, json: text === "" ? null : (JSON.parse(text) as unknown) };
}

beforeAll(async () => {
  served = await serveFakeImmich(immich.handle);
  seed = await seedHousehold();
});

afterAll(async () => {
  await served.close();
  await db.$disconnect();
});

describe("/api/v1/integrations/immich/albums", () => {
  it("is for admins only", async () => {
    const routes = [
      [ALBUMS, "GET"],
      [LINK, "PUT"],
      [UNLINK, "DELETE"],
    ] as const;
    for (const [handler, method] of routes) {
      const options = { params: { id: CAMPING } };
      expect((await call(handler, method, "/api/v1/integrations/immich", options)).status).toBe(
        401,
      );
      for (const principal of [seed.adult, seed.child, seed.display, seed.contributor]) {
        const response = await call(handler, method, "/api/v1/integrations/immich", {
          ...options,
          principal,
        });
        expect(response.status).toBe(403);
      }
    }
  });

  it("PHO-1: answers 409 until Immich is connected", async () => {
    expect(await asAdmin(ALBUMS, "GET")).toMatchObject({
      status: 409,
      json: { code: "immich_not_connected" },
    });
    expect(await asAdmin(LINK, "PUT", { params: { id: CAMPING } })).toMatchObject({
      status: 409,
      json: { code: "immich_not_connected" },
    });
    const connected = await asAdmin(PUT, "PUT", { body: { address: served.address, apiKey: KEY } });
    expect(connected.status).toBe(200);
  });

  it("PHO-1: lists Immich's albums, and links one as a Lantern album named from Immich", async () => {
    const before = immichAlbumsResponseSchema.parse((await asAdmin(ALBUMS, "GET")).json);
    expect(before.albums.map((album) => [album.name, album.albumId])).toEqual([
      ["Beach", null],
      ["beach", null],
      ["Camping trip", null],
    ]);

    const linked = await asAdmin(LINK, "PUT", { params: { id: CAMPING } });
    const choice = immichAlbumChoiceSchema.parse(linked.json);
    expect(choice).toMatchObject({ id: CAMPING, name: "Camping trip", assetCount: 1 });
    const album = await db.album.findUniqueOrThrow({ where: { id: choice.albumId ?? "" } });
    expect(album).toMatchObject({ name: "Camping trip", immichAlbumId: CAMPING, deletedAt: null });
    // Linking it again changes nothing.
    const again = immichAlbumChoiceSchema.parse(
      (await asAdmin(LINK, "PUT", { params: { id: CAMPING } })).json,
    );
    expect(again.albumId).toBe(album.id);
    expect(await db.album.count({ where: { immichAlbumId: CAMPING } })).toBe(1);

    // Two Immich albums whose names differ only in case get names the album chips can tell apart.
    await asAdmin(LINK, "PUT", { params: { id: BEACH } });
    await asAdmin(LINK, "PUT", { params: { id: SECOND_BEACH } });
    const beaches = await db.album.findMany({
      where: { immichAlbumId: { in: [BEACH, SECOND_BEACH] } },
      orderBy: { createdAt: "asc" },
    });
    expect(beaches.map((row) => row.name)).toEqual(["Beach", "beach (2)"]);

    const missing = await asAdmin(LINK, "PUT", { params: { id: NOWHERE } });
    expect(missing).toMatchObject({ status: 404, json: { code: "immich_not_found" } });
    const audits = await db.auditLog.findMany({ where: { action: "immich.link" } });
    expect(audits).toHaveLength(3);
  });

  it("PHO-1: unlinks an album, repeatably, and linking it again revives the same album", async () => {
    const album = await db.album.findUniqueOrThrow({ where: { immichAlbumId: CAMPING } });
    expect((await asAdmin(UNLINK, "DELETE", { params: { id: CAMPING } })).status).toBe(204);
    expect((await asAdmin(UNLINK, "DELETE", { params: { id: CAMPING } })).status).toBe(204);
    expect(
      (await db.album.findUniqueOrThrow({ where: { id: album.id } })).deletedAt,
    ).not.toBeNull();
    const choices = immichAlbumsResponseSchema.parse((await asAdmin(ALBUMS, "GET")).json);
    expect(choices.albums.find((choice) => choice.id === CAMPING)?.albumId).toBeNull();

    const relinked = immichAlbumChoiceSchema.parse(
      (await asAdmin(LINK, "PUT", { params: { id: CAMPING } })).json,
    );
    expect(relinked.albumId).toBe(album.id);
    expect((await db.album.findUniqueOrThrow({ where: { id: album.id } })).deletedAt).toBeNull();
  });

  it("PHO-1: lists a linked album Immich no longer has, so it can be unlinked", async () => {
    immich.state.albums = immich.state.albums.filter((album) => album.id !== SECOND_BEACH);
    const choices = immichAlbumsResponseSchema.parse((await asAdmin(ALBUMS, "GET")).json);
    expect(choices.albums.find((choice) => choice.id === SECOND_BEACH)).toMatchObject({
      name: "beach (2)",
      assetCount: null,
      inImmich: false,
    });
  });

  it("PHO-1: a stored key Lantern can't reach Immich with is a 502 with Immich's code", async () => {
    immich.state.apiKey = "rotated-in-immich";
    const choices = await asAdmin(ALBUMS, "GET");
    expect(choices).toMatchObject({ status: 502, json: { code: "immich_unauthorized" } });
    immich.state.apiKey = KEY;
  });

  it("PHO-1: the key is in no response, and linking and unlinking are audited", async () => {
    expect(bodies.length).toBeGreaterThan(8);
    for (const body of bodies) expect(body).not.toContain(KEY);
    const audits = await db.auditLog.findMany({ where: { action: { startsWith: "immich." } } });
    expect(audits.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(["immich.connect", "immich.link", "immich.unlink"]),
    );
    expect(JSON.stringify(audits)).not.toContain(KEY);
  });
});
