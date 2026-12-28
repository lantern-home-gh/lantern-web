// route.int.test.ts: GET /api/v1/albums: the albums for everyone in the household, the contributor and a display too,
// Recently added first; and no writes, since albums are the Immich albums an admin chose.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { albumSchema } from "@app/shared";
import * as z from "zod";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../members/test-support";
import * as route from "./route";

vi.mock("@/server/principal", () => import("../members/test-support"));

let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
  await getDb().album.create({
    data: { name: "Camping trip", immichAlbumId: "0b6a3c8e-2f0d-4c1a-9a51-6f1e2d3c4b5a" },
  });
});

afterAll(async () => {
  await getDb().$disconnect();
});

describe("/api/v1/albums", () => {
  it("PHO-5, APP-5: lists the albums for everyone, the contributor and a display too, Recently added first", async () => {
    for (const principal of [seed.admin, seed.adult, seed.child, seed.contributor, seed.display]) {
      const response = await call(route.GET, "GET", "/api/v1/albums", { principal });
      expect(response.status).toBe(200);
      const albums = z.array(albumSchema).parse(await response.json());
      expect(albums.map((album) => album.kind)).toEqual(["recent", "album"]);
    }
  });

  // Next.js answers 405 for a method the route doesn't export.
  it("PHO-5: makes no albums: Settings → Integrations chooses Immich's", () => {
    expect(Object.keys(route)).not.toContain("POST");
  });
});
