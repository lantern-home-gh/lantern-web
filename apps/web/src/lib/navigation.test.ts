// navigation.test.ts: screenPath, the one way a screen shared by the app and the display builds paths, agrees with
// each surface's own router for every tab both know.

import { describe, expect, it } from "vitest";
import { TABS, appPath, type Tab } from "../app/app/router";
import { DISPLAY_TABS, displayPath } from "../app/display/router";
import { screenPath } from "./navigation";

describe("screenPath", () => {
  it("DASH-1: gives Home as each surface's root, a display's naming the tab", () => {
    expect(screenPath("app", "home")).toBe("/app");
    expect(screenPath("app", "home")).toBe(appPath("home"));
    expect(screenPath("display", "home")).toBe("/display/home");
  });

  it("DASH-1: names the calendar on both surfaces, since /app is Home", () => {
    expect(screenPath("app", "calendar")).toBe("/app/calendar");
    expect(screenPath("app", "calendar")).toBe(appPath("calendar"));
    expect(screenPath("display", "calendar")).toBe("/display/calendar");
  });

  it("agrees with appPath for the meals", () => {
    expect(screenPath("app", "meals")).toBe(appPath("meals"));
    expect(screenPath("display", "meals")).toBe("/display/meals");
  });

  it("agrees with appPath for the lists, the board and one list", () => {
    expect(screenPath("app", "lists")).toBe(appPath("lists"));
    expect(screenPath("app", "lists", "x")).toBe(appPath("lists", "x"));
    expect(screenPath("display", "lists", "x")).toBe("/display/lists/x");
  });

  it("agrees with appPath for the to-dos, all of them and one list's", () => {
    expect(screenPath("app", "todos")).toBe(appPath("todos"));
    expect(screenPath("app", "todos", "x")).toBe(appPath("todos", "x"));
    expect(screenPath("display", "todos", "x")).toBe("/display/todos/x");
  });

  it("agrees with appPath and displayPath for every tab both routers know", () => {
    for (const tab of DISPLAY_TABS) {
      expect(screenPath("display", tab)).toBe(displayPath(tab));
      expect(screenPath("display", tab, "x")).toBe(displayPath(tab, "x"));
      if ((TABS as readonly string[]).includes(tab)) {
        expect(screenPath("app", tab)).toBe(appPath(tab as Tab));
        expect(screenPath("app", tab, "x")).toBe(appPath(tab as Tab, "x"));
      }
    }
  });
});
