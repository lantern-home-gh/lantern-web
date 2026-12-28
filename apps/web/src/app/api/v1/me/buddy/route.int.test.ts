// route.int.test.ts: PUT /api/v1/me/buddy: a signed-in member, a child included, sets and clears their own buddy; a
// display can't, and a buddy outside the set is refused.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb } from "@app/core";
import { memberSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../../members/test-support";
import { PUT } from "./route";

vi.mock("@/server/principal", () => import("../../members/test-support"));

let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
});

afterAll(async () => {
  await getDb().$disconnect();
});

describe("PUT /api/v1/me/buddy", () => {
  it("THM-3: answers 401 without credentials and 403 for a display", async () => {
    expect((await call(PUT, "PUT", "/api/v1/me/buddy", { body: { buddyId: "owl" } })).status).toBe(
      401,
    );
    const display = await call(PUT, "PUT", "/api/v1/me/buddy", {
      principal: seed.display,
      body: { buddyId: "owl" },
    });
    expect(display.status).toBe(403);
  });

  it("THM-3: lets a child choose their own buddy and clear it, and refuses one outside the set", async () => {
    const put = (buddyId: string | null) =>
      call(PUT, "PUT", "/api/v1/me/buddy", { principal: seed.child, body: { buddyId } });
    const set = await put("dino");
    expect(set.status).toBe(200);
    expect(memberSchema.parse(await set.json())).toMatchObject({
      id: seed.ids.child,
      buddyId: "dino",
    });
    expect((await put("dragon")).status).toBe(400);
    const cleared = await put(null);
    expect(memberSchema.parse(await cleared.json()).buddyId).toBeNull();
  });
});
