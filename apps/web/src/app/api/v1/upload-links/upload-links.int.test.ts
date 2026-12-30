// upload-links.int.test.ts: GET, POST, PATCH, and DELETE /api/v1/upload-links: adults and admins make a link and see its
// token once, list the live ones, switch one's automatic approval, and revoke one.

// Children and relatives can't; a revoked or expired link opens nothing (PHO-8).

import { getDb, liveUploadLink } from "@app/core";
import {
  Temporal,
  createdUploadLinkSchema,
  uploadLinkSchema,
  uploadLinksResponseSchema,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../members/test-support";
import { DELETE, PATCH } from "./[id]/route";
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
    expect(await liveUploadLink(getDb(), token)).toEqual({
      id: link.id,
      name: "Grandma",
      autoApprove: false,
    });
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

  // An app from before the switch makes a link without it, and that link's photos wait as they always did.
  it("PHO-8: a link approves its photos only once an adult switches it on, and its address stays", async () => {
    const { link, token } = createdUploadLinkSchema.parse(
      await (await make({ name: "Grandpa", expiresInDays: null })).json(),
    );
    expect(link.autoApprove).toBe(false);
    const patch = (body: unknown, principal = seed.adult) =>
      call(PATCH, "PATCH", `/api/v1/upload-links/${link.id}`, {
        principal,
        params: { id: link.id },
        body,
      });
    expect((await patch({ autoApprove: true }, seed.child)).status).toBe(403);
    expect((await patch({ autoApprove: true }, seed.contributor)).status).toBe(403);
    expect((await patch({ autoApprove: "yes" })).status).toBe(400);
    expect((await liveUploadLink(getDb(), token))?.autoApprove).toBe(false);

    const on = await patch({ autoApprove: true });
    expect(on.status).toBe(200);
    expect(uploadLinkSchema.parse(await on.json())).toMatchObject({
      id: link.id,
      name: "Grandpa",
      autoApprove: true,
    });
    expect(await liveUploadLink(getDb(), token)).toMatchObject({ id: link.id, autoApprove: true });
    const audited = await getDb().auditLog.findFirstOrThrow({
      where: { action: "upload_link.update", entityId: link.id },
    });
    expect(audited.diff).toEqual({ autoApprove: true });

    await call(DELETE, "DELETE", `/api/v1/upload-links/${link.id}`, {
      principal: seed.adult,
      params: { id: link.id },
    });
    expect((await patch({ autoApprove: false })).status).toBe(404);
  });

  it("PHO-8: an adult can make a link that approves its photos from the start", async () => {
    const { link } = createdUploadLinkSchema.parse(
      await (await make({ name: "Oma", expiresInDays: null, autoApprove: true })).json(),
    );
    expect(link.autoApprove).toBe(true);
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
