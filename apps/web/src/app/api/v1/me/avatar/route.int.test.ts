// route.int.test.ts: PUT /api/v1/me/avatar: a signed-in member, a child included, sets an uploaded picture as their own
// avatar and clears it; a display can't, and a photo that can't be a picture is refused.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, uploadPicture } from "@app/core";
import { memberSchema } from "@app/shared";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../../members/test-support";
import { PUT } from "./route";

vi.mock("@/server/principal", () => import("../../members/test-support"));

let seed: Seed;
let dataDir = "";

beforeAll(async () => {
  seed = await seedHousehold();
  dataDir = await mkdtemp(path.join(tmpdir(), "lantern-avatar-"));
  process.env.APP_DATA_DIR = dataDir;
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await getDb().$disconnect();
});

describe("PUT /api/v1/me/avatar", () => {
  it("PHO-1: answers 401 without credentials, 403 for a display, and 400 for an id that isn't one", async () => {
    const body = { photoId: null };
    expect((await call(PUT, "PUT", "/api/v1/me/avatar", { body })).status).toBe(401);
    expect(
      (await call(PUT, "PUT", "/api/v1/me/avatar", { principal: seed.display, body })).status,
    ).toBe(403);
    const malformed = await call(PUT, "PUT", "/api/v1/me/avatar", {
      principal: seed.child,
      body: { photoId: "me.jpg" },
    });
    expect(malformed.status).toBe(400);
  });

  it("PHO-1: lets a child set the picture they uploaded and clear it, and refuses a photo that isn't there", async () => {
    const jpeg = await sharp({
      create: { width: 320, height: 240, channels: 3, background: "#3080c8" },
    })
      .jpeg()
      .toBuffer();
    const uploaded = await uploadPicture(
      getDb(),
      seed.child,
      new Response(new Uint8Array(jpeg)).body,
    );
    const put = (photoId: string | null) =>
      call(PUT, "PUT", "/api/v1/me/avatar", { principal: seed.child, body: { photoId } });
    const set = await put(uploaded.id);
    expect(set.status).toBe(200);
    expect(memberSchema.parse(await set.json())).toMatchObject({
      id: seed.ids.child,
      avatarPhotoId: uploaded.id,
      avatarUrl: uploaded.url,
    });
    const unknown = await put("0190a6f0-0000-7000-8000-000000000000");
    expect(unknown.status).toBe(422);
    expect(((await unknown.json()) as { code?: string }).code).toBe("unknown_photo");
    const cleared = memberSchema.parse(await (await put(null)).json());
    expect(cleared.avatarPhotoId ?? null).toBeNull();
    expect(cleared.avatarUrl ?? null).toBeNull();
  });
});
