// plan-menu.test.ts: the Plan menu's items: everything for those who may plan in the app, nothing for a child; no pages
// on a display, every write behind a PIN unless it may already plan; and no saving an empty week as a template.

import { describe, expect, it } from "vitest";
import { planMenuItems } from "./plan-menu";

describe("planMenuItems", () => {
  it("MEAL-8: gives an adult in the app every item, unguarded, and a child none", () => {
    expect(planMenuItems("app", true, true)).toEqual([
      { item: "repeat", guarded: false, disabled: false },
      { item: "saveTemplate", guarded: false, disabled: false },
      { item: "applyTemplate", guarded: false, disabled: false },
      { item: "manageTemplates", guarded: false, disabled: false },
      { item: "slots", guarded: false, disabled: false },
    ]);
    expect(planMenuItems("app", false, true)).toEqual([]);
  });

  // DSP-5, MEM-1: a display without a PIN shows the menu, but every write asks for one first.
  it("MEAL-8: guards every item on a display unless it may already plan", () => {
    expect(planMenuItems("display", false, true).every((entry) => entry.guarded)).toBe(true);
    expect(planMenuItems("display", false, true)).toHaveLength(3);
    // Manage templates and Meal slots are pages of the app's own, which a display can't open.
    for (const canEdit of [false, true]) {
      const items = planMenuItems("display", canEdit, true).map((entry) => entry.item);
      expect(items).not.toContain("manageTemplates");
      expect(items).not.toContain("slots");
    }
    expect(planMenuItems("display", true, true).some((entry) => entry.guarded)).toBe(false);
  });

  // An empty week saved as a template made one of "No meals", which applying adds nothing from (#1404).
  it("MEAL-8: makes Save week as template unavailable, and only it, while the week has no meals", () => {
    for (const surface of ["app", "display"] as const) {
      const disabled = planMenuItems(surface, true, false)
        .filter((entry) => entry.disabled)
        .map((entry) => entry.item);
      expect(disabled).toEqual(["saveTemplate"]);
      expect(planMenuItems(surface, true, true).some((entry) => entry.disabled)).toBe(false);
    }
  });
});
