// route.int.test.ts: PUT /api/v1/settings/reports and the setting /household carries: nothing sent before an answer,
// the answer audited and announced, Free always on and refusing off, Full keeping the choice, an empty address hiding it.

// TEL-1 (#1872, SPEC Section 6.21).

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, reportsActive, reportsStep, type Principal } from "@app/core";
import { householdSchema } from "@app/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as HOUSEHOLD } from "../../household/route";
import { call, noticeNumber, seedCalendar, type EventSeed } from "../../events/test-support";
import { PUT } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

const db = getDb();
let seed: EventSeed;

beforeAll(async () => {
  seed = await seedCalendar();
});

afterEach(() => {
  delete process.env.APP_TELEMETRY_URL;
  delete process.env.APP_PLAN;
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

/**
 * Answers the setting as someone.
 *
 * @param on - Send reports, or not.
 * @param principal - Who answers.
 * @returns The response.
 */
const answer = (on: boolean, principal: Principal = seed.admin) =>
  call(PUT, "PUT", "/api/v1/settings/reports", { principal, body: { on } });

/**
 * The household's setting as /household reads it.
 *
 * @returns The reports setting.
 */
async function read() {
  const response = await call(HOUSEHOLD, "GET", "/api/v1/household", { principal: seed.adult });
  return householdSchema.parse(await response.json()).reports;
}

/**
 * The household's stored setting, for `reportsActive`.
 *
 * @returns The row's choice and when it was made.
 */
function stored() {
  return db.household.findFirstOrThrow({
    select: { reportsOn: true, reportsAnsweredAt: true, reportId: true },
  });
}

describe("the reports setting", () => {
  it("TEL-1: is hidden, and sends nothing, while APP_TELEMETRY_URL is empty, its default", async () => {
    expect(await read()).toMatchObject({ available: false });
    expect(reportsStep()).toBe("hidden");
    expect(reportsActive(await stored())).toBe(false);
    // Even on the free plan: there's nowhere to send.
    process.env.APP_PLAN = "free";
    expect(reportsActive(await stored())).toBe(false);
  });

  // A household set up before TEL-1 never saw the setup step.
  it("TEL-1: sends nothing before an admin answers, and gives the household a random report id", async () => {
    process.env.APP_TELEMETRY_URL = "https://reports.example.test";
    expect(await read()).toEqual({ available: true, alwaysOn: false, on: true, answered: false });
    expect(reportsStep()).toBe("ask");
    const row = await stored();
    expect(reportsActive(row)).toBe(false);
    const household = await db.household.findFirstOrThrow({ select: { id: true } });
    expect(row.reportId).toMatch(/^[0-9a-f-]{36}$/u);
    expect(row.reportId).not.toBe(household.id);
  });

  it("TEL-1: refuses everyone but an admin, a display elevated too", async () => {
    process.env.APP_TELEMETRY_URL = "https://reports.example.test";
    for (const principal of [seed.adult, seed.child, seed.contributor, seed.display]) {
      expect((await answer(true, principal)).status).toBe(403);
    }
    expect((await read())?.answered).toBe(false);
  });

  it("TEL-1: stores an admin's answer, audited and announced, and sends from then on", async () => {
    process.env.APP_TELEMETRY_URL = "https://reports.example.test";
    const before = seed.notices.length;
    const response = await answer(true);
    expect(response.status).toBe(200);
    expect(householdSchema.parse(await response.json()).reports).toEqual({
      available: true,
      alwaysOn: false,
      on: true,
      answered: true,
    });
    expect(reportsActive(await stored())).toBe(true);
    expect((await noticeNumber(seed, before + 1)).entities).toContain("household");
    const audit = await db.auditLog.findFirstOrThrow({
      where: { action: "household.reports" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit.diff).toEqual({ on: true });
    // Turned off, nothing more is sent.
    expect((await answer(false)).status).toBe(200);
    expect(await read()).toMatchObject({ on: false, answered: true });
    expect(reportsActive(await stored())).toBe(false);
  });

  it("TEL-1: on the free plan reads as on and answered, refuses off with not_in_plan, and keeps the choice for Full", async () => {
    process.env.APP_TELEMETRY_URL = "https://reports.example.test";
    // The household chose off on Full (above), then moved to Free.
    process.env.APP_PLAN = "free";
    expect(await read()).toEqual({ available: true, alwaysOn: true, on: true, answered: true });
    expect(reportsStep()).toBe("always");
    expect(reportsActive(await stored())).toBe(true);
    const refused = await answer(false);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ code: "not_in_plan" });
    expect((await stored()).reportsOn).toBe(false);
    // Back on Full, the stored choice stands again.
    process.env.APP_PLAN = "full";
    expect(await read()).toMatchObject({ alwaysOn: false, on: false, answered: true });
    expect(reportsActive(await stored())).toBe(false);
  });
});
