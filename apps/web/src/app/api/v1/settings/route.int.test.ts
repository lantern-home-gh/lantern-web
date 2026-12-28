// route.int.test.ts: GET and PUT /api/v1/settings: 401 without credentials; 403 for an adult, a child, and a display;
// 400 for a zone that doesn't exist, a grid that ends before it starts, and weather without a location.

// A storage warning threshold outside 50% to 99% is a 400 too. An admin's PUT changes everything, keeps other keys in
// the settings blob, is audited, and leaves an existing event's instants and tzid as they were after the time zone
// changed. Turning the budget on fixes its currency from the locale.

process.env.APP_BASE_URL = "http://localhost:3000";
process.env.APP_SECRET_KEY = "0123456789abcdef0123456789abcdef";

import { createCalendar, createEvent, getDb, getHousehold, STARTER_CATEGORIES } from "@app/core";
import { Temporal, householdSchema, type HouseholdUpdateBody } from "@app/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, PUT } from "./route";
import { call, seedHousehold, type Seed } from "../members/test-support";

vi.mock("@/server/principal", () => import("../members/test-support"));

const db = getDb();
let seed: Seed;

const BODY: HouseholdUpdateBody = {
  name: "The Does, moved",
  timezone: "America/New_York",
  locale: "en-US",
  timeFormat: "h24",
  weekStart: 1,
  units: "imperial",
  location: { label: "Bristol, England, United Kingdom", lat: 51.45523, lon: -2.59665 },
  settings: { elevationMinutes: 5, gridStart: 6, gridEnd: 22, theme: "dark" },
};

beforeAll(async () => {
  seed = await seedHousehold();
  // A key another module keeps in the blob, which an update must leave alone.
  await db.household.updateMany({ data: { settings: { weatherCache: "kept" } } });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("/api/v1/settings", () => {
  it("answers 401 without credentials and 403 for anyone but an admin", async () => {
    expect((await call(GET, "GET", "/api/v1/settings")).status).toBe(401);
    expect((await call(PUT, "PUT", "/api/v1/settings", { body: BODY })).status).toBe(401);
    for (const principal of [seed.adult, seed.child, seed.display]) {
      expect((await call(GET, "GET", "/api/v1/settings", { principal })).status).toBe(403);
      expect((await call(PUT, "PUT", "/api/v1/settings", { principal, body: BODY })).status).toBe(
        403,
      );
    }
    const admin = await call(GET, "GET", "/api/v1/settings", { principal: seed.admin });
    expect(admin.status).toBe(200);
    expect(householdSchema.parse(await admin.json()).settings).toEqual({
      elevationMinutes: 2,
      gridStart: 7,
      gridEnd: 21,
      theme: "auto",
      accent: "teal",
      weather: false,
      // MEAL-3: the stored blob has no recipeImport key, so it reads as off.
      recipeImport: false,
      // LST-13: likewise off until an admin turns it on.
      linkPreviews: false,
      // FB-5: nor Help improve recipe import, which reads as off.
      importCorrections: false,
      // RWD-8: nor a points key, which reads as on.
      points: true,
      // THM-2: nor a celebration sound, which reads as off.
      celebrationSound: false,
      // THM-5: nor a holiday mode, which reads as off.
      holidayMode: "off",
      // PHO-6: nor a storage warning threshold, which reads as 90%.
      storageWarningPercent: 90,
      // MEAL-7: nor how long a favourite goes before it's suggested, which reads as 3 weeks.
      mealSuggestionWeeks: 3,
      // AI-5: nor food preferences, which read as none.
      mealPreferences: "",
      // BUD-1: nor the budget, which reads as off, and has no currency until it's first turned on.
      budget: false,
      // DASH-2 (#1798): nor Home's scale, which reads as 100%.
      dashboardScale: 100,
    });
  });

  it("MEAL-3: turns recipe import on and off", async () => {
    for (const recipeImport of [true, false]) {
      const response = await call(PUT, "PUT", "/api/v1/settings", {
        principal: seed.admin,
        body: { ...BODY, settings: { ...BODY.settings, recipeImport } },
      });
      expect(householdSchema.parse(await response.json()).settings.recipeImport).toBe(recipeImport);
      const read = await call(GET, "GET", "/api/v1/settings", { principal: seed.admin });
      expect(householdSchema.parse(await read.json()).settings.recipeImport).toBe(recipeImport);
    }
  });

  it("THM-5: chooses a holiday mode and turns it off again", async () => {
    for (const holidayMode of ["winter", "off"] as const) {
      const response = await call(PUT, "PUT", "/api/v1/settings", {
        principal: seed.admin,
        body: { ...BODY, settings: { ...BODY.settings, holidayMode } },
      });
      expect(householdSchema.parse(await response.json()).settings.holidayMode).toBe(holidayMode);
      const read = await call(GET, "GET", "/api/v1/settings", { principal: seed.admin });
      expect(householdSchema.parse(await read.json()).settings.holidayMode).toBe(holidayMode);
    }
  });

  it("BUD-1, BUD-2: turns the budget on with the locale's currency and the starter categories, once", async () => {
    const on = await call(PUT, "PUT", "/api/v1/settings", {
      principal: seed.admin,
      body: { ...BODY, locale: "en-GB", settings: { ...BODY.settings, budget: true } },
    });
    expect(householdSchema.parse(await on.json()).settings).toMatchObject({
      budget: true,
      budgetCurrency: "GBP",
    });
    // BUD-2: with the starter categories, once.
    const starters = await db.budgetCategory.findMany({
      orderBy: [{ kind: "asc" }, { sortOrder: "asc" }],
    });
    expect(starters).toHaveLength(STARTER_CATEGORIES.length);
    expect(starters.slice(0, 2).map((category) => category.name)).toEqual([
      "Salary or wages",
      "Side income",
    ]);
    // A new locale leaves the stored amounts' currency alone, off and on again too.
    for (const budget of [false, true]) {
      const moved = await call(PUT, "PUT", "/api/v1/settings", {
        principal: seed.admin,
        body: { ...BODY, locale: "de-DE", settings: { ...BODY.settings, budget } },
      });
      expect(householdSchema.parse(await moved.json()).settings).toMatchObject({
        budget,
        budgetCurrency: "GBP",
      });
    }
    expect(await db.budgetCategory.count()).toBe(STARTER_CATEGORIES.length);
    // One that isn't a currency is refused.
    const wrong = await call(PUT, "PUT", "/api/v1/settings", {
      principal: seed.admin,
      body: { ...BODY, settings: { ...BODY.settings, budgetCurrency: "ZZZ" } },
    });
    expect(wrong.status).toBe(400);
    await call(PUT, "PUT", "/api/v1/settings", {
      principal: seed.admin,
      body: { ...BODY, settings: { ...BODY.settings, budget: false } },
    });
  });

  it("PHO-6: saves the storage warning threshold, from 50% to 99%", async () => {
    for (const storageWarningPercent of [70, 90]) {
      const response = await call(PUT, "PUT", "/api/v1/settings", {
        principal: seed.admin,
        body: { ...BODY, settings: { ...BODY.settings, storageWarningPercent } },
      });
      expect(response.status).toBe(200);
      const read = await call(GET, "GET", "/api/v1/settings", { principal: seed.admin });
      expect(householdSchema.parse(await read.json()).settings.storageWarningPercent).toBe(
        storageWarningPercent,
      );
    }
    for (const storageWarningPercent of [49, 100, 85.5]) {
      const response = await call(PUT, "PUT", "/api/v1/settings", {
        principal: seed.admin,
        body: { ...BODY, settings: { ...BODY.settings, storageWarningPercent } },
      });
      expect(response.status, String(storageWarningPercent)).toBe(400);
    }
  });

  it("refuses a zone that doesn't exist and a grid that ends before it starts", async () => {
    for (const body of [
      { ...BODY, timezone: "Mars/Olympus_Mons" },
      { ...BODY, settings: { ...BODY.settings, gridStart: 9, gridEnd: 9 } },
      { ...BODY, locale: "not a locale" },
      { ...BODY, location: { label: "Nowhere", lat: 91, lon: 0 } },
      // Weather needs a location (CAL-3).
      { ...BODY, location: null, settings: { ...BODY.settings, weather: true } },
    ]) {
      const response = await call(PUT, "PUT", "/api/v1/settings", { principal: seed.admin, body });
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
  });

  // A field an older client didn't know was filled with its default and replaced the stored value (#1351).
  it("keeps a stored setting an older client's body leaves out, and checks the merged settings", async () => {
    const save = (settings: object) =>
      call(PUT, "PUT", "/api/v1/settings", { principal: seed.admin, body: { ...BODY, settings } });
    expect(
      (await save({ ...BODY.settings, storageWarningPercent: 75, points: false })).status,
    ).toBe(200);
    const older = await save({ elevationMinutes: 4 });
    expect(older.status).toBe(200);
    expect(householdSchema.parse(await older.json()).settings).toMatchObject({
      elevationMinutes: 4,
      storageWarningPercent: 75,
      points: false,
      gridStart: 6,
      gridEnd: 22,
    });
    const backwards = await save({ gridEnd: 5 });
    expect(backwards.status).toBe(422);
    expect(await backwards.json()).toMatchObject({ code: "invalid_grid" });
    expect((await save({ points: true })).status).toBe(200);
  });

  it("changes everything for an admin, audited, and moves no event when the zone changes", async () => {
    await createCalendar(db, seed.admin, {
      name: "Home",
      color: "coral",
      visible: true,
      defaultMemberIds: [],
    });
    const start = Temporal.Instant.from("2031-03-12T10:00:00Z");
    const event = await createEvent(db, seed.admin, {
      title: "Dentist",
      when: { allDay: false, start, end: start.add({ hours: 1 }), tzid: "Europe/London" },
    });

    const response = await call(PUT, "PUT", "/api/v1/settings", {
      principal: seed.admin,
      body: BODY,
    });
    expect(response.status).toBe(200);
    expect(householdSchema.parse(await response.json())).toMatchObject(BODY);
    expect(await getHousehold(db)).toMatchObject(BODY);

    const row = await db.household.findFirstOrThrow({ where: { singleton: true } });
    expect(row.settings).toMatchObject({ weatherCache: "kept", theme: "dark" });
    // A null location clears the three columns.
    const cleared = await call(PUT, "PUT", "/api/v1/settings", {
      principal: seed.admin,
      body: { ...BODY, location: null },
    });
    expect(householdSchema.parse(await cleared.json()).location).toBeNull();
    const audit = await db.auditLog.findFirst({ where: { action: "household.update" } });
    expect(audit).toMatchObject({ entity: "household", memberId: seed.ids.admin });

    const stored = await db.event.findUniqueOrThrow({ where: { id: event.id } });
    expect(stored.startAt?.toISOString()).toBe("2031-03-12T10:00:00.000Z");
    expect(stored.tzid).toBe("Europe/London");
  });
});
