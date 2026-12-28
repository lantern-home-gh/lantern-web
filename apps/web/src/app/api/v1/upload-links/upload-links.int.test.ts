// upload-links.int.test.ts: GET, POST, and DELETE /api/v1/upload-links: adults and admins make a link and see its
// token once, list the live ones, and revoke one.

// Children and relatives can't; a revoked or expired link opens nothing (PHO-8).

import { getDb, liveUploadLink } from "@app/core";
import { Temporal, createdUploadLinkSchema, uploadLinksResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../members/test-support";
import { DELETE } from "./[id]/route";
import { GET, POST } from "./route";

vi.mock("@/server/principal", () => import("../members/test-support"));

let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
});

afterAll(async () => {
  await getDb().$disconnect();
});

/**
 * Makes a link through the route.
 *
 * @param body - Who it's for and how long it lasts.
 * @param principal - Who makes it; the adult by default.
 * @returns The response.
 */
const make = (body: unknown, principal = seed.adult) =>
  call(POST, "POST", "/api/v1/upload-links", { principal, body });

describe("upload links", () => {
  it("PHO-8: an adult makes a link and sees its token once; the list never shows it", async () => {
    const made = await make({ name: "Grandma", expiresInDays: null });
    expect(made.status).toBe(201);
    const { link, token } = createdUploadLinkSchema.parse(await made.json());
    expect(link).toMatchObject({ name: "Grandma", expiresAt: null, waiting: 0 });
    expect(await liveUploadLink(getDb(), token)).toEqual({ id: link.id, name: "Grandma" });
    // Kept as its hash: the token itself is nowhere in the database's row.
    const row = await getDb().uploadLink.findUniqueOrThrow({ where: { id: link.id } });
    expect(row.tokenHash).not.toContain(token);
    const listed = await call(GET, "GET", "/api/v1/upload-links", { principal: seed.admin });
    const text = await listed.text();
    expect(text).not.toContain(token);
    expect(uploadLinksResponseSchema.parse(JSON.parse(text)).map((one) => one.name)).toContain(
      "Grandma",
    );
    expect(
      await getDb().auditLog.count({ where: { action: "upload_link.create", entityId: link.id } }),
    ).toBe(1);
  });

  it("PHO-8: is for adults and admins only", async () => {
    expect((await make({ name: "Uncle Joe", expiresInDays: 7 }, seed.child)).status).toBe(403);
    expect((await make({ name: "Uncle Joe", expiresInDays: 7 }, seed.contributor)).status).toBe(
      403,
    );
    expect((await call(GET, "GET", "/api/v1/upload-links", { principal: seed.child })).status).toBe(
      403,
    );
    expect((await make({ name: "", expiresInDays: null })).status).toBe(400);
  });

  it("PHO-8: a revoked link opens nothing and leaves the list; revoking it again is a 404", async () => {
    const { link, token } = createdUploadLinkSchema.parse(
      await (await make({ name: "Aunt May", expiresInDays: null })).json(),
    );
    const path = `/api/v1/upload-links/${link.id}`;
    const revoke = (principal = seed.adult) =>
      call(DELETE, "DELETE", path, { principal, params: { id: link.id } });
    expect((await revoke(seed.child)).status).toBe(403);
    expect((await revoke()).status).toBe(204);
    expect(await liveUploadLink(getDb(), token)).toBeNull();
    const listed = uploadLinksResponseSchema.parse(
      await (await call(GET, "GET", "/api/v1/upload-links", { principal: seed.adult })).json(),
    );
    expect(listed.map((one) => one.id)).not.toContain(link.id);
    expect((await revoke()).status).toBe(404);
  });

  it("PHO-8: an expiring link opens until its last day ends, and nothing after", async () => {
    const { token } = createdUploadLinkSchema.parse(
      await (await make({ name: "Cousin Ana", expiresInDays: 1 })).json(),
    );
    const soon = Temporal.Now.instant().add({ hours: 23 });
    const later = Temporal.Now.instant().add({ hours: 25 });
    expect(await liveUploadLink(getDb(), token, soon)).not.toBeNull();
    expect(await liveUploadLink(getDb(), token, later)).toBeNull();
    expect(await liveUploadLink(getDb(), "not-a-token")).toBeNull();
  });
});
