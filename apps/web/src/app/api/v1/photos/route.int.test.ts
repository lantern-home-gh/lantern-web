// route.int.test.ts: GET /api/v1/photos: the library's pages for everyone in the household and every display; and no
// POST, since photos come only from Immich.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { photosResponseSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../events/test-support";
import { GET } from "./route";

vi.mock("@/server/principal", () => import("../events/test-support"));

let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await getDb().$disconnect();
});

describe("GET /api/v1/photos", () => {
  it("answers 401 without credentials, and a page to every role and a display", async () => {
    expect((await call(GET, "GET", "/api/v1/photos")).status).toBe(401);
    for (const principal of [seed.admin, seed.adult, seed.child, seed.contributor, seed.display]) {
      const response = await call(GET, "GET", "/api/v1/photos?limit=10", { principal });
      expect(response.status).toBe(200);
      photosResponseSchema.parse(await response.json());
    }
  });

  it("answers 400 for a limit past the largest page", async () => {
    const response = await call(GET, "GET", "/api/v1/photos?limit=101", { principal: seed.adult });
    expect(response.status).toBe(400);
  });

  // Home's photos card asks for Recently added by when photos were added; the order itself is library.int.test.ts's.
  it("DASH-1: takes an order by when added, and answers 400 for an order it doesn't know", async () => {
    const added = await call(GET, "GET", "/api/v1/photos?album=recent&order=added", {
      principal: seed.adult,
    });
    expect(added.status).toBe(200);
    photosResponseSchema.parse(await added.json());
    const other = await call(GET, "GET", "/api/v1/photos?order=caption", { principal: seed.adult });
    expect(other.status).toBe(400);
  });
});

// PHO-1: photos come only from Immich, so the route takes no uploads; Next.js answers 405 for a method it doesn't export.
describe("POST /api/v1/photos", () => {
  it("PHO-1: isn't there: nobody uploads photos to Lantern", async () => {
    expect(Object.keys(await import("./route"))).not.toContain("POST");
  });
});
