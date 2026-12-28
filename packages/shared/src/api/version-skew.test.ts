// version-skew.test.ts: what an older bundle reads from a newer server (or a server after a rollback) without failing:
// change notices naming new entities, dashboards with new cards, and settings with values it doesn't know.

import { describe, expect, it } from "vitest";
import { readChangeNotice } from "./changes";
import { dashboardSchema } from "./dashboard";
import { householdSettingsReadSchema } from "./household";

// Each of these failed whole on the first value it didn't know (#1351).
describe("reading across versions", () => {
  it("keeps a notice's known entities, and drops one that names none", () => {
    expect(readChangeNotice({ entities: ["event", "telescope"], ids: ["e1"] })).toEqual({
      entities: ["event"],
      ids: ["e1"],
    });
    expect(readChangeNotice({ entities: ["telescope"] })).toBeNull();
    expect(readChangeNotice({ entities: "event" })).toBeNull();
  });

  it("reads a dashboard with a card it doesn't have, leaving that card out", () => {
    const dashboard = dashboardSchema.parse({
      cards: [
        { card: "agenda", visible: true },
        { card: "telescope", visible: true },
        { card: "photos", visible: false },
      ],
      source: "household",
    });
    expect(dashboard.cards).toEqual([
      { card: "agenda", visible: true },
      { card: "photos", visible: false },
    ]);
  });

  it("reads settings with a theme and accent it doesn't know as their defaults, keeping the rest", () => {
    const settings = householdSettingsReadSchema.parse({
      theme: "aurora",
      accent: "chartreuse",
      gridStart: 6,
      elevationMinutes: "five",
    });
    expect(settings).toMatchObject({
      theme: "auto",
      accent: "teal",
      gridStart: 6,
      elevationMinutes: 2,
    });
  });
});
