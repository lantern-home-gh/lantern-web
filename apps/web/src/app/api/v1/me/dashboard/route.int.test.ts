// route.int.test.ts: /api/v1/me/dashboard: 401 without credentials; every role and a display see the household's
// layout until a member keeps their own, which only they see, and a display and a login without a member can't.

// A member's layout round-trips complete, each card placed on the grid with the scale, a card it leaves out follows it,
// shown, an arrangement from before the grid reads as its columns, a stored card Lantern doesn't have is left out,
// DELETE goes back to the household's, and the household's comes from Settings with its scale, kept by a save that
// doesn't send it; each write is announced. A display's own layout and scale come from its settings (#813, #1798).

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, type Principal } from "@app/core";
import {
  DASHBOARD_CARDS,
  dashboardSchema,
  householdSchema,
  layoutCards,
  type Dashboard,
  type DashboardEntry,
  type HouseholdUpdateBody,
} from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { call, seedCalendar, type EventSeed } from "../../events/test-support";
import { PATCH as patchDevice } from "../../devices/[id]/route";
import { GET as getSettings, PUT as putSettings } from "../../settings/route";
import { DELETE, GET, PUT } from "./route";

vi.mock("@/server/principal", () => import("../../events/test-support"));

let seed: EventSeed;
const db = getDb();

beforeAll(async () => {
  seed = await seedCalendar();
});

afterAll(async () => {
  await seed.listener.stop();
  await db.$disconnect();
});

const read = async (principal: Principal) =>
  dashboardSchema.parse(
    await (await call(GET, "GET", "/api/v1/me/dashboard", { principal })).json(),
  );
const save = (cards: unknown, principal = seed.adult, scale?: unknown) =>
  call(PUT, "PUT", "/api/v1/me/dashboard", {
    principal,
    body: scale === undefined ? { cards } : { cards, scale },
  });
const reset = (principal = seed.adult) =>
  call(DELETE, "DELETE", "/api/v1/me/dashboard", { principal });

/**
 * A dashboard's cards in order, shown or hidden, without their places, with whose it is.
 *
 * @param dashboard - The dashboard read.
 * @returns Its order and source.
 */
function arrangement(dashboard: Dashboard) {
  return {
    cards: dashboard.cards.map(({ card, visible }) => ({ card, visible })),
    source: dashboard.source,
  };
}

/** Every card, shown, in the default order: the household's until an admin arranges it. */
// Every card, shown but This month, which starts hidden (BUD-6).
const DEFAULT = DASHBOARD_CARDS.map((card) => ({ card, visible: card !== "budget" }));

/**
 * Replaces the household's settings as Settings → Household does, from what GET /settings answered.
 *
 * @param dashboard - The household's layout to send, or none to leave it out.
 * @param dashboardScale - Its scale to send, or none to send what was read.
 * @returns The response.
 */
async function saveHousehold(
  dashboard?: DashboardEntry[],
  dashboardScale?: number,
): Promise<Response> {
  const current = householdSchema.parse(
    await (await call(getSettings, "GET", "/api/v1/settings", { principal: seed.admin })).json(),
  );
  // What Settings → Household sends, less the arrangement it read, which the caller decides.
  const settings = {
    ...current.settings,
    ...(dashboardScale === undefined ? {} : { dashboardScale }),
  };
  delete settings.dashboard;
  const body: HouseholdUpdateBody = {
    ...current,
    settings: dashboard === undefined ? settings : { ...settings, dashboard },
  };
  return call(putSettings, "PUT", "/api/v1/settings", { principal: seed.admin, body });
}

/**
 * Waits for a notice naming just these entities among those since `before`. Not by its place: a notice can arrive late
 * on a busy runner, after the next test has counted, as the second reset's did (#681).
 *
 * @param before - How many notices had arrived before the write.
 * @param entities - The entities the write's notice names.
 */
async function expectNotice(before: number, entities: readonly string[]) {
  await vi.waitFor(
    () => {
      expect(seed.notices.slice(before).map((notice) => notice.entities)).toContainEqual(entities);
    },
    { timeout: 5_000 },
  );
}

describe("/api/v1/me/dashboard", () => {
  it("answers 401 without credentials, and shows every role but the contributor, and a display the household's layout", async () => {
    expect((await call(GET, "GET", "/api/v1/me/dashboard")).status).toBe(401);
    for (const principal of [seed.admin, seed.adult, seed.child, seed.display]) {
      expect(await read(principal)).toEqual({
        cards: layoutCards(undefined),
        scale: 100,
        source: "household",
      });
    }
    // The contributor reads only what Photos needs (APP-5).
    expect(
      (await call(GET, "GET", "/api/v1/me/dashboard", { principal: seed.contributor })).status,
    ).toBe(403);
  });

  it("refuses a display, and a login without a member, a layout of their own", async () => {
    const cards = [{ card: "meals", visible: false }];
    expect((await save(cards, seed.display)).status).toBe(403);
    expect((await reset(seed.display)).status).toBe(403);
    const memberless: Principal = { kind: "user", userId: "user-none", memberId: null, role: null };
    expect((await call(GET, "GET", "/api/v1/me/dashboard", { principal: memberless })).status).toBe(
      403,
    );
    expect((await save(cards, memberless)).status).toBe(403);
  });

  it("answers 400 for a card listed twice or one Lantern doesn't have, a place off the grid, or a bad scale", async () => {
    expect(
      (
        await save([
          { card: "meals", visible: true },
          { card: "meals", visible: false },
        ])
      ).status,
    ).toBe(400);
    expect((await save([{ card: "weather", visible: true }])).status).toBe(400);
    const placed = { card: "meals", visible: true, column: 1, row: 1, width: 4, height: 3 };
    expect((await save([{ ...placed, column: 13 }])).status).toBe(400);
    expect((await save([{ card: "meals", visible: true, column: 1 }])).status).toBe(400);
    for (const scale of [70, 155, 102]) {
      expect((await save([placed], seed.adult, scale)).status, String(scale)).toBe(400);
    }
  });

  // DASH-2's acceptance: an arrangement made in one browser shows in another, which is the same member's read. A client
  // from before the grid sends order and visibility only, which reads as the columns it shows.
  it("DASH-2: keeps a member's arrangement for them alone, complete, and announces it", async () => {
    const before = seed.notices.length;
    const cards = [
      { card: "todos", visible: true },
      { card: "agenda", visible: false },
    ] satisfies DashboardEntry[];
    const saved = await save(cards);
    expect(saved.status).toBe(200);
    const expected = {
      cards: [
        ...cards,
        { card: "meals", visible: true },
        { card: "grocery", visible: true },
        { card: "countdowns", visible: true },
        { card: "chores", visible: true },
        { card: "photos", visible: true },
        { card: "budget", visible: false },
      ],
      source: "member",
    };
    const answered = dashboardSchema.parse(await saved.json());
    expect(arrangement(answered)).toEqual(expected);
    expect(answered.cards).toEqual(layoutCards(cards));
    expect(answered.scale).toBe(100);
    expect(await read(seed.adult)).toEqual(answered);
    await expectNotice(before, ["dashboard"]);
    // Nobody else's changes: another member and a display still see the household's.
    expect((await read(seed.admin)).source).toBe("household");
    expect((await read(seed.display)).source).toBe("household");
  });

  // #1798: a layout's places and scale round-trip, made valid; a save without a scale, from a client before the grid,
  // keeps the stored one.
  it("DASH-2: keeps a member's layout with its places and scale, and the scale when a save leaves it out", async () => {
    const cards = [
      { card: "agenda", visible: true, column: 1, row: 1, width: 8, height: 6 },
      // Overlapping the agenda, and wider than countdowns may be: moved down and narrowed.
      { card: "countdowns", visible: true, column: 5, row: 2, width: 12, height: 2 },
    ];
    const saved = dashboardSchema.parse(await (await save(cards, seed.adult, 125)).json());
    expect(saved.scale).toBe(125);
    expect(saved.cards.find((entry) => entry.card === "countdowns")).toMatchObject({
      column: 5,
      row: 7,
      width: 6,
    });
    expect(await read(seed.adult)).toEqual(saved);

    const kept = dashboardSchema.parse(await (await save(cards)).json());
    expect(kept.scale).toBe(125);
    expect((await read(seed.adult)).scale).toBe(125);
  });

  // After a rollback, a stored arrangement can name a card this version doesn't have.
  it("DASH-3: leaves out a stored card Lantern doesn't have", async () => {
    const adult = seed.adult.kind === "user" ? seed.adult.memberId : null;
    await db.memberDashboard.update({
      where: { memberId: adult ?? "" },
      data: {
        cards: [
          { card: "photo", visible: true },
          { card: "countdowns", visible: false },
        ],
      },
    });
    const { cards } = await read(seed.adult);
    expect(cards[0]).toMatchObject({ card: "countdowns", visible: false });
    expect(cards.map((entry) => entry.card).sort()).toEqual([...DASHBOARD_CARDS].sort());
  });

  it("DASH-2: goes back to the household's layout, and again changes nothing", async () => {
    const before = seed.notices.length;
    const response = await reset();
    expect(response.status).toBe(200);
    expect(arrangement(dashboardSchema.parse(await response.json()))).toEqual({
      cards: DEFAULT,
      source: "household",
    });
    await expectNotice(before, ["dashboard"]);
    expect((await reset()).status).toBe(200);
    expect((await read(seed.adult)).source).toBe("household");
  });

  it("DASH-2: shows the household's layout and scale from Settings, kept by a save that doesn't send them", async () => {
    const before = seed.notices.length;
    const household = [
      { card: "agenda", visible: true },
      { card: "grocery", visible: false },
    ] satisfies DashboardEntry[];
    expect((await saveHousehold(household, 90)).status).toBe(200);
    await expectNotice(before, ["household", "dashboard"]);
    const expected = {
      cards: [
        ...household,
        { card: "meals", visible: true },
        { card: "todos", visible: true },
        { card: "countdowns", visible: true },
        { card: "chores", visible: true },
        { card: "photos", visible: true },
        { card: "budget", visible: false },
      ],
      source: "household",
    };
    const shown = await read(seed.display);
    expect(arrangement(shown)).toEqual(expected);
    expect(shown.scale).toBe(90);
    expect(await read(seed.child)).toEqual(shown);

    // Settings → Household sends what it read; left out, the arrangement stays, and the notice is the household's.
    expect((await saveHousehold()).status).toBe(200);
    await expectNotice(before, ["household"]);
    expect(await read(seed.display)).toEqual(shown);
    expect((await saveHousehold(undefined, 101)).status).toBe(400);
  });

  // #813: the hall's display leads with photos while the kitchen's keeps the household's; saving its settings refreshes
  // its Home, which reads the dashboard rather than the device.
  it("DASH-2: shows a display its own layout and scale from its settings, and announces a change to it", async () => {
    const deviceId = "0190f3a0-0000-7000-8000-0000000008d2";
    await db.device.create({
      data: {
        id: deviceId,
        name: "Hall",
        pairedAt: new Date(),
        pairedByMemberId: seed.ids.admin,
        tokenHash: "8".repeat(64),
      },
    });
    const hall: Principal = {
      kind: "device",
      deviceId,
      permissions: { editEvents: true, editLists: true },
    };
    expect((await read(hall)).source).toBe("household");

    const before = seed.notices.length;
    const own = [
      { card: "photos", visible: true, column: 1, row: 1, width: 8, height: 8 },
      { card: "agenda", visible: false },
    ];
    const saved = await call(patchDevice, "PATCH", `/api/v1/devices/${deviceId}`, {
      principal: seed.admin,
      params: { id: deviceId },
      body: { settings: { dashboard: own, dashboardScale: 140 } },
    });
    expect(saved.status).toBe(200);
    await expectNotice(before, ["device", "dashboard"]);
    const { cards, scale, source } = await read(hall);
    expect(source).toBe("display");
    expect(scale).toBe(140);
    expect(cards[0]).toEqual(own[0]);
    expect(cards[1]).toMatchObject({ card: "agenda", visible: false });
    expect(cards.map((entry) => entry.card).sort()).toEqual([...DASHBOARD_CARDS].sort());
    expect((await read(seed.display)).source).toBe("household");
    const refused = await call(patchDevice, "PATCH", `/api/v1/devices/${deviceId}`, {
      principal: seed.admin,
      params: { id: deviceId },
      body: { settings: { dashboardScale: 160 } },
    });
    expect(refused.status).toBe(400);

    // Settings with none go back to the household's; one left out is kept (#1351).
    await call(patchDevice, "PATCH", `/api/v1/devices/${deviceId}`, {
      principal: seed.admin,
      params: { id: deviceId },
      body: { settings: {} },
    });
    expect((await read(hall)).source).toBe("display");
    await call(patchDevice, "PATCH", `/api/v1/devices/${deviceId}`, {
      principal: seed.admin,
      params: { id: deviceId },
      body: { settings: { dashboard: null, dashboardScale: null } },
    });
    expect(await read(hall)).toMatchObject({ source: "household", scale: 90 });
  });
});
