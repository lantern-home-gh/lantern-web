// settings.int.test.ts: PATCH /api/v1/devices/:id for a display's settings: the fields validate (an unknown text size,
// a bad member id, a view that doesn't exist, an unknown orientation are 400).

// An admin in the app may change them, an adult may not, and on the display itself only an admin's PIN elevation may (a
// plain display and an elevated adult get 403 `admin_only`); what is saved comes back with defaults filled in.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { getDb, sha256Hex } from "@app/core";
import { deviceSchema } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PATCH } from "./[id]/route";
import { call, seedHousehold, type Seed } from "./test-support";

vi.mock("@/server/principal", () => import("./test-support"));

const db = getDb();
const TOKEN = "d".repeat(64);
let seed: Seed;

/** A screensaver nobody has set: on after 10 minutes, the whole library shuffled, with every overlay and card. */
const SCREENSAVER_DEFAULTS = {
  enabled: true,
  idleMinutes: 10,
  albumIds: [],
  order: "shuffle",
  panZoom: true,
  videos: true,
  clock: true,
  weather: true,
  caption: true,
  cards: true,
  cardKinds: ["agenda", "meal", "countdowns"],
};
let id: string;

/**
 * A PATCH of the display's settings.
 *
 * @param body - The body.
 * @param options - The principal, or the device cookie.
 * @param options.principal - A person.
 * @param options.cookie - The display's cookie.
 * @returns The response.
 */
function patch(
  body: unknown,
  options: { principal?: Seed["admin"]; cookie?: boolean } = {},
): Promise<Response> {
  return call(PATCH, "PATCH", `/api/v1/devices/${id}`, {
    body,
    params: { id },
    principal: options.principal,
    headers: options.cookie === true ? { cookie: `lantern.device=${TOKEN}` } : undefined,
  });
}

beforeAll(async () => {
  seed = await seedHousehold();
  id = (
    await db.device.create({
      data: {
        name: "Kitchen",
        pairedAt: new Date(),
        pairedByMemberId: seed.ids.admin,
        tokenHash: sha256Hex(TOKEN),
      },
    })
  ).id;
});

afterAll(async () => {
  await db.$disconnect();
});

describe("PATCH /api/v1/devices/:id settings", () => {
  it("validates the settings", async () => {
    for (const body of [
      { settings: { fontScale: "huge" } },
      { settings: { visibleMemberIds: ["kit"] } },
      { defaultView: "year" },
      { orientation: "sideways" },
      { settings: { night: { start: "25:00" } } },
      { settings: { screensaver: { idleMinutes: 0 } } },
      { settings: { screensaver: { albumIds: ["camping"] } } },
      { settings: { screensaver: { order: "random" } } },
    ]) {
      expect((await patch(body, { principal: seed.admin })).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("lets an admin set everything, and fills the defaults in on the way back", async () => {
    const response = await patch(
      {
        orientation: "portrait",
        defaultView: "month",
        settings: {
          fontScale: "larger",
          visibleMemberIds: [seed.ids.admin, seed.ids.child],
          permissions: { editEvents: false, editLists: true },
        },
      },
      { principal: seed.admin },
    );
    expect(response.status).toBe(200);
    expect(deviceSchema.parse(await response.json())).toMatchObject({
      orientation: "portrait",
      defaultView: "month",
      settings: {
        fontScale: "larger",
        visibleMemberIds: [seed.ids.admin, seed.ids.child],
        permissions: { editEvents: false, editLists: true },
      },
    });
    // A partial settings object changes only what it names: a field an older client leaves out keeps its value
    // (#1351), and null puts one back to its default.
    const reset = await patch(
      { settings: { fontScale: "default", visibleMemberIds: null } },
      { principal: seed.admin },
    );
    expect(deviceSchema.parse(await reset.json()).settings).toEqual({
      fontScale: "default",
      theme: "household",
      visibleMemberIds: null,
      permissions: { editEvents: false, editLists: true },
      night: { enabled: false, start: "22:00", end: "06:30", style: "dim" },
      screensaver: SCREENSAVER_DEFAULTS,
      todayPanel: false,
      onScreenKeyboard: true,
      noTouch: false,
      screenTransitions: true,
      homeTab: "home",
      choresView: "day",
    });
  });

  // #812: a display nobody touches keeps the switch, a body from before it keeps it too (#1351), and it's off by default.
  it("DSP-2: saves No touch, off by default", async () => {
    const saved = await patch({ settings: { noTouch: true } }, { principal: seed.admin });
    expect(saved.status).toBe(200);
    expect(deviceSchema.parse(await saved.json()).settings.noTouch).toBe(true);
    const older = await patch({ settings: { fontScale: "large" } }, { principal: seed.admin });
    expect(deviceSchema.parse(await older.json()).settings.noTouch).toBe(true);
    const cleared = await patch({ settings: { noTouch: null } }, { principal: seed.admin });
    expect(deviceSchema.parse(await cleared.json()).settings.noTouch).toBe(false);
  });

  it("PHO-3: saves the screensaver's settings, and fills in the fields a body leaves out", async () => {
    const album = "019a0000-de30-7000-8016-000000000002";
    const saved = await patch(
      { settings: { screensaver: { idleMinutes: 5, albumIds: ["recent", album], order: "date" } } },
      { principal: seed.admin },
    );
    expect(saved.status).toBe(200);
    expect(deviceSchema.parse(await saved.json()).settings.screensaver).toEqual({
      ...SCREENSAVER_DEFAULTS,
      idleMinutes: 5,
      albumIds: ["recent", album],
      order: "date",
    });
    // A row from before the screensaver has no `screensaver` at all, and reads with every default.
    await db.device.update({ where: { id }, data: { settings: { fontScale: "default" } } });
    const old = await patch({ name: "Kitchen" }, { principal: seed.admin });
    expect(deviceSchema.parse(await old.json()).settings.screensaver).toEqual(SCREENSAVER_DEFAULTS);
  });

  // A display's settings column was replaced whole, so an older client's body reset every field added since, nested
  // ones too (#1351); it's merged over what's stored now.
  it("keeps stored settings a body leaves out, nested ones too", async () => {
    expect(
      (
        await patch(
          { settings: { noTouch: true, screensaver: { videos: false, idleMinutes: 5 } } },
          { principal: seed.admin },
        )
      ).status,
    ).toBe(200);
    const older = await patch(
      { settings: { fontScale: "large", screensaver: { idleMinutes: 9 } } },
      { principal: seed.admin },
    );
    expect(older.status).toBe(200);
    expect(deviceSchema.parse(await older.json()).settings).toMatchObject({
      fontScale: "large",
      noTouch: true,
      screensaver: { videos: false, idleMinutes: 9 },
    });
    await patch(
      { settings: { noTouch: false, fontScale: "default", screensaver: { videos: true } } },
      { principal: seed.admin },
    );
  });

  // The home tab reads unknown values as Home, on the way in too, so a tab missing from the schema would be saved as
  // Home without a word (LST-8 adds To-dos, DASH-1 Home).
  it("DSP-2: keeps To-dos as the home tab, and reads a tab it doesn't know as Home", async () => {
    const todos = await patch({ settings: { homeTab: "todos" } }, { principal: seed.admin });
    expect(deviceSchema.parse(await todos.json()).settings.homeTab).toBe("todos");
    const unknown = await patch({ settings: { homeTab: "attic" } }, { principal: seed.admin });
    expect(deviceSchema.parse(await unknown.json()).settings.homeTab).toBe("home");
  });

  // #1283: a display can open Chores on the week, and a body without the field keeps it (#1351).
  it("CHR-3: saves the view Chores opens on, the day by default", async () => {
    const week = await patch({ settings: { choresView: "week" } }, { principal: seed.admin });
    expect(deviceSchema.parse(await week.json()).settings.choresView).toBe("week");
    const older = await patch({ settings: { fontScale: "large" } }, { principal: seed.admin });
    expect(deviceSchema.parse(await older.json()).settings.choresView).toBe("week");
    const cleared = await patch({ settings: { choresView: null } }, { principal: seed.admin });
    expect(deviceSchema.parse(await cleared.json()).settings.choresView).toBe("day");
  });

  it("refuses an adult, a plain display, and an elevated adult; allows an elevated admin", async () => {
    expect((await patch({ name: "Hall" }, { principal: seed.adult })).status).toBe(403);
    const plain = await patch({ name: "Hall" }, { cookie: true });
    expect(plain.status).toBe(403);
    expect(((await plain.json()) as { code: string }).code).toBe("admin_only");

    const future = new Date(Date.now() + 60_000);
    await db.deviceElevation.create({
      data: { deviceId: id, memberId: seed.ids.adult, expiresAt: future },
    });
    expect((await patch({ name: "Hall" }, { cookie: true })).status).toBe(403);
    await db.deviceElevation.update({
      where: { deviceId: id },
      data: { memberId: seed.ids.admin },
    });
    const elevated = await patch({ name: "Hall" }, { cookie: true });
    expect(elevated.status).toBe(200);
    expect(deviceSchema.parse(await elevated.json()).name).toBe("Hall");
    // Audited as the admin on the device.
    const audit = await db.auditLog.findFirst({
      where: { action: "device.update" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).toMatchObject({ actor: "device", actorId: id, memberId: seed.ids.admin });
  });
});
