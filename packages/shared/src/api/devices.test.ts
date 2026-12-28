// devices.test.ts: a display's home tab reads as Home by default, and when stored as one it doesn't have; its
// screensaver shows every dashboard card by default; its tabs fade in unless turned off; Chores opens on the day.

import { describe, expect, it } from "vitest";
import { deviceSettingsSchema, screensaverSettingsSchema } from "./devices";

describe("deviceSettingsSchema's homeTab", () => {
  it("DSP-2: is Home by default, and keeps a tab chosen", () => {
    expect(deviceSettingsSchema.parse({}).homeTab).toBe("home");
    expect(deviceSettingsSchema.parse({ homeTab: "calendar" }).homeTab).toBe("calendar");
    expect(deviceSettingsSchema.parse({ homeTab: "meals" }).homeTab).toBe("meals");
  });

  // DASH-1: a stored tab that isn't available opens Home, such as one from a later version after a rollback.
  it("DASH-1: reads a tab the display doesn't have as Home", () => {
    expect(deviceSettingsSchema.parse({ homeTab: "inbox" }).homeTab).toBe("home");
    expect(deviceSettingsSchema.parse({ homeTab: "rewards" }).homeTab).toBe("rewards");
  });
});

describe("deviceSettingsSchema's choresView", () => {
  // Settings stored before #1283 have none, and a view from a later version mustn't lose the display's settings.
  it("CHR-3: opens Chores on the day unless the week is chosen", () => {
    expect(deviceSettingsSchema.parse({}).choresView).toBe("day");
    expect(deviceSettingsSchema.parse({ choresView: "week" }).choresView).toBe("week");
    expect(deviceSettingsSchema.parse({ choresView: "month" }).choresView).toBe("day");
  });
});

describe("deviceSettingsSchema's screenTransitions", () => {
  // A display's settings stored before #1182 have no such field, and a stored value out of shape keeps it on.
  it("#1182: on by default, off when turned off", () => {
    expect(deviceSettingsSchema.parse({}).screenTransitions).toBe(true);
    expect(deviceSettingsSchema.parse({ screenTransitions: false }).screenTransitions).toBe(false);
    expect(deviceSettingsSchema.parse({ screenTransitions: "no" }).screenTransitions).toBe(true);
  });
});

describe("screensaverSettingsSchema's cards", () => {
  // PHO-3: a display set up before the cards shows them all, and one choosing none shows none.
  it("PHO-3: shows every card by default, and keeps the cards chosen", () => {
    expect(screensaverSettingsSchema.parse({})).toMatchObject({
      cards: true,
      cardKinds: ["agenda", "meal", "countdowns"],
    });
    expect(screensaverSettingsSchema.parse({ cardKinds: ["meal"] }).cardKinds).toEqual(["meal"]);
    expect(screensaverSettingsSchema.parse({ cardKinds: [] }).cardKinds).toEqual([]);
  });

  it("PHO-3: reads a card it doesn't have as every card", () => {
    expect(screensaverSettingsSchema.parse({ cardKinds: ["chores"] }).cardKinds).toEqual([
      "agenda",
      "meal",
      "countdowns",
    ]);
  });
});
