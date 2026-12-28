// route.int.test.ts: GET and PUT /api/v1/me/onboarding: a signed-in member reads their role's first steps and moves
// their own first run, the contributor included.

// No one, a display, and a login without a member can't, and a stage that isn't one is refused.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, onboardingStageOf, type Principal } from "@app/core";
import { onboardingStageResponseSchema, onboardingStepsSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedHousehold, type Seed } from "../../members/test-support";
import { GET, PUT } from "./route";

vi.mock("@/server/principal", () => import("../../members/test-support"));

const PATH = "/api/v1/me/onboarding";
let seed: Seed;
let memberless: Principal;

beforeAll(async () => {
  seed = await seedHousehold();
  memberless = { kind: "user", userId: "user-nobody", memberId: null, role: null };
});

afterAll(async () => {
  await getDb().$disconnect();
});

describe("GET /api/v1/me/onboarding", () => {
  it("SET-7: answers 401 without credentials, and 403 for a display and a login without a member", async () => {
    expect((await call(GET, "GET", PATH)).status).toBe(401);
    expect((await call(GET, "GET", PATH, { principal: seed.display })).status).toBe(403);
    expect((await call(GET, "GET", PATH, { principal: memberless })).status).toBe(403);
  });

  it("SET-7: answers each role's first steps, and none for the contributor", async () => {
    const read = async (principal: Principal) => {
      const response = await call(GET, "GET", PATH, { principal });
      expect(response.status).toBe(200);
      return onboardingStepsSchema.parse(await response.json()).steps.map((step) => step.id);
    };
    expect(await read(seed.admin)).toEqual([
      "event",
      "calendars",
      "family",
      "chore",
      "display",
      "phone",
    ]);
    expect(await read(seed.adult)).toEqual(["password", "phone", "feed"]);
    expect(await read(seed.child)).toEqual(["buddy"]);
    expect(await read(seed.contributor)).toEqual([]);
  });
});

describe("PUT /api/v1/me/onboarding", () => {
  it("SET-6: answers 401 without credentials, 403 for a display and a login without a member, and 400 for a stage that isn't one", async () => {
    const body = { stage: "done" };
    expect((await call(PUT, "PUT", PATH, { body })).status).toBe(401);
    expect((await call(PUT, "PUT", PATH, { principal: seed.display, body })).status).toBe(403);
    expect((await call(PUT, "PUT", PATH, { principal: memberless, body })).status).toBe(403);
    const bad = await call(PUT, "PUT", PATH, { principal: seed.adult, body: { stage: "later" } });
    expect(bad.status).toBe(400);
    expect(await onboardingStageOf(getDb(), "user-sam")).toBe("welcome");
  });

  it("SET-6: moves the caller's own first run, the contributor's too, and answers with the stage", async () => {
    const put = async (principal: Principal, stage: string) => {
      const response = await call(PUT, "PUT", PATH, { principal, body: { stage } });
      expect(response.status).toBe(200);
      return onboardingStageResponseSchema.parse(await response.json());
    };
    expect(await put(seed.adult, "checklist")).toEqual({ stage: "checklist" });
    expect(await onboardingStageOf(getDb(), "user-sam")).toBe("checklist");
    expect(await put(seed.contributor, "done")).toEqual({ stage: "done" });
    // The rest of the household is left as it was.
    expect(await onboardingStageOf(getDb(), "user-jo")).toBe("welcome");
  });
});
