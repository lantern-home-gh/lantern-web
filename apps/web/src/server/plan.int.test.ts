// plan.int.test.ts: the plan's acceptance on the server: with APP_PLAN=free, AI's, photos', and the budget's routes
// answer 403 `not_in_plan`, and /household names the plan; unset or `full`, they answer as before.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, getAiStatus } from "@app/core";
import { householdSchema, NOT_IN_PLAN, problemSchema } from "@app/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as aiImports } from "@/app/api/v1/ai/imports/route";
import { GET as budgets } from "@/app/api/v1/budgets/route";
import { GET as household } from "@/app/api/v1/household/route";
import { GET as immich } from "@/app/api/v1/integrations/immich/route";
import { call, seedHousehold, type Seed } from "@/app/api/v1/members/test-support";
import { GET as photos } from "@/app/api/v1/photos/route";
import { GET as uploadLinks } from "@/app/api/v1/upload-links/route";
import type { RouteHandler } from "./route";

vi.mock("@/server/principal", () => import("@/app/api/v1/members/test-support"));

let seed: Seed;

beforeAll(async () => {
  seed = await seedHousehold();
});

afterEach(() => {
  delete process.env.APP_PLAN;
  delete process.env.APP_UPGRADE_URL;
});

afterAll(async () => {
  await getDb().$disconnect();
});

/** One route of each area the free plan leaves out, with its path. */
const LEFT_OUT: readonly (readonly [string, RouteHandler])[] = [
  ["/api/v1/ai/imports", aiImports],
  ["/api/v1/budgets", budgets],
  ["/api/v1/integrations/immich", immich],
  ["/api/v1/photos", photos],
  ["/api/v1/upload-links", uploadLinks],
];

/**
 * The problem code a route answered with, or null for a success.
 *
 * @param response - The route's answer.
 * @returns Its code.
 */
async function codeOf(response: Response): Promise<string | null> {
  if (response.ok) return null;
  return problemSchema.parse(await response.json()).code;
}

describe("HOST-1: the plan on the server", () => {
  it("refuses what the free plan leaves out with 403 not_in_plan", async () => {
    process.env.APP_PLAN = "free";
    for (const [path, handler] of LEFT_OUT) {
      const response = await call(handler, "GET", path, { principal: seed.admin });
      expect(response.status, path).toBe(403);
      expect(await codeOf(response), path).toBe(NOT_IN_PLAN);
    }
  });

  // A self-hosted install has no plan, and Full has everything: neither may refuse anything for its plan.
  it("refuses nothing for its plan when unset or full", async () => {
    for (const plan of [undefined, "full"]) {
      if (plan === undefined) delete process.env.APP_PLAN;
      else process.env.APP_PLAN = plan;
      for (const [path, handler] of LEFT_OUT) {
        const response = await call(handler, "GET", path, { principal: seed.admin });
        expect(await codeOf(response), `${path} (${plan ?? "unset"})`).not.toBe(NOT_IN_PLAN);
      }
    }
  });

  it("names the plan and the upgrade address on /household, and reads AI as off on free", async () => {
    process.env.APP_PLAN = "free";
    process.env.APP_UPGRADE_URL = "https://my.lanternhome.app/account";
    const free = householdSchema.parse(
      await (await call(household, "GET", "/api/v1/household", { principal: seed.child })).json(),
    );
    expect(free).toMatchObject({ plan: "free", upgradeUrl: "https://my.lanternhome.app/account" });
    expect(await getAiStatus(getDb(), seed.admin)).toEqual({ enabled: false, vision: false });
    delete process.env.APP_PLAN;
    delete process.env.APP_UPGRADE_URL;
    const self = householdSchema.parse(
      await (await call(household, "GET", "/api/v1/household", { principal: seed.child })).json(),
    );
    expect(self).toMatchObject({ plan: "self", upgradeUrl: null });
  });
});
