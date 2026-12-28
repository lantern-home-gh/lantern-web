// route.int.test.ts: PATCH /api/v1/photos/:id: a photo hidden for good by adults, refusals for a child, the
// contributor, and a display without a PIN, 400 for a caption or showing one again, 404 outside the library; no DELETE.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import { mediaKey, newUuidv7, photoSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../../members/test-support";
import { PATCH } from "./route";

vi.mock("@/server/principal", () => import("../../members/test-support"));

let seed: Seed;
let photoId = "";

beforeAll(async () => {
  seed = await seedHousehold();
  photoId = newUuidv7();
  await getDb().photo.create({
    data: {
      id: photoId,
      source: "immich",
      sourceRef: "asset-1",
      displayKey: mediaKey(photoId, "display", "webp"),
      thumbKey: mediaKey(photoId, "thumb", "webp"),
    },
  });
});

afterAll(async () => {
  await getDb().$disconnect();
});

const patch = (body: unknown, principal: Principal, id = photoId) =>
  call(PATCH, "PATCH", `/api/v1/photos/${id}`, { principal, body, params: { id } });

describe("PATCH /api/v1/photos/:id", () => {
  it("PHO-4: lets an adult hide it, never show it again, and refuses a child, the contributor, and a display", async () => {
    const hidden = await patch({ hidden: true }, seed.adult);
    expect(hidden.status).toBe(200);
    expect(photoSchema.parse(await hidden.json()).hidden).toBe(true);
    // Hiding deleted its files, so there's nothing to show again (#1209).
    expect((await patch({ hidden: false }, seed.adult)).status).toBe(400);
    for (const principal of [seed.child, seed.contributor, seed.display]) {
      expect((await patch({ hidden: true }, principal)).status).toBe(403);
    }
  });

  // Captions are the photo's description in Immich (PHO-1), so a caption alone is a body without a change.
  it("PHO-1: answers 400 for a caption, and for no change", async () => {
    expect((await patch({ caption: "Sunday lunch" }, seed.adult)).status).toBe(400);
    expect((await patch({}, seed.adult)).status).toBe(400);
  });

  it("answers 404 for a photo that isn't in the library", async () => {
    expect((await patch({ hidden: true }, seed.adult, newUuidv7())).status).toBe(404);
  });
});

// PHO-4: Lantern only hides photos; Next.js answers 405 for a method the route doesn't export.
describe("DELETE /api/v1/photos/:id", () => {
  it("PHO-4: isn't there: a photo leaves only when it leaves its Immich albums", async () => {
    expect(Object.keys(await import("./route"))).not.toContain("DELETE");
  });
});
