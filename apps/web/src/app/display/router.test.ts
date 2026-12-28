// router.test.ts: the wall display's routing: paths round-trip, /display and unknown tabs open the display's home tab,
// Home unless its settings name another, and a home tab that hasn't shipped opens Home.

import { describe, expect, it } from "vitest";
import { DISPLAY_TABS, displayPath, parseDisplayPath } from "./router";

describe("display routes", () => {
  it("DSP-3: round-trip every tab, with and without a view", () => {
    for (const tab of DISPLAY_TABS) {
      expect(parseDisplayPath(displayPath(tab))).toEqual({ tab, view: [] });
      expect(parseDisplayPath(displayPath(tab, "a", "b"))).toEqual({ tab, view: ["a", "b"] });
    }
  });

  it("DASH-1, DSP-2: open the home tab, Home by default, at /display and for a tab that doesn't exist", () => {
    expect(parseDisplayPath("/display")).toEqual({ tab: "home", view: [] });
    expect(parseDisplayPath("/display/x/y")).toEqual({ tab: "home", view: [] });
    expect(parseDisplayPath("/elsewhere")).toEqual({ tab: "home", view: [] });
    expect(parseDisplayPath("/display", "calendar")).toEqual({ tab: "calendar", view: [] });
  });

  // A display set to open on a tab a later version adds, or one not shipped yet, still opens.
  it("DSP-2: open Home when the home tab hasn't shipped", () => {
    expect(parseDisplayPath("/display", "meals").tab).toBe(
      (DISPLAY_TABS as readonly string[]).includes("meals") ? "meals" : "home",
    );
  });

  // LST-8: a display can open on To-dos, and keeps a to-do list's id under the tab.
  it("DSP-2: opens To-dos as the home tab, and one to-do list under it", () => {
    expect(parseDisplayPath("/display", "todos")).toEqual({ tab: "todos", view: [] });
    expect(parseDisplayPath("/display/todos/x")).toEqual({ tab: "todos", view: ["x"] });
  });

  // #1212: Rewards moved under Chores; a kiosk's start page and a display set to open on Rewards still reach it.
  it("RWD-3, DSP-2: opens Rewards under Chores, from its old address and as the home tab", () => {
    expect(DISPLAY_TABS).not.toContain("rewards");
    expect(parseDisplayPath("/display/rewards")).toEqual({ tab: "chores", view: ["rewards"] });
    expect(parseDisplayPath("/display", "rewards")).toEqual({ tab: "chores", view: ["rewards"] });
    expect(parseDisplayPath("/display/chores/rewards", "rewards")).toEqual({
      tab: "chores",
      view: ["rewards"],
    });
  });

  it("always names the tab, since a bare /display is the home tab", () => {
    expect(displayPath("calendar")).toBe("/display/calendar");
  });
});
