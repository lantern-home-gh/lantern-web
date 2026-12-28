// router.test.ts: paths to routes and back, including what an unknown path falls back to.

import { describe, expect, it } from "vitest";
import { appPath, isUnknownAppPath, parseAppPath } from "./router";

describe("parseAppPath", () => {
  it("reads the tab and the view under it", () => {
    expect(parseAppPath("/app")).toEqual({ tab: "home", view: [] });
    expect(parseAppPath("/app/")).toEqual({ tab: "home", view: [] });
    expect(parseAppPath("/app/calendar")).toEqual({ tab: "calendar", view: [] });
    expect(parseAppPath("/app/more")).toEqual({ tab: "more", view: [] });
    expect(parseAppPath("/app/lists")).toEqual({ tab: "lists", view: [] });
    expect(parseAppPath("/app/meals")).toEqual({ tab: "meals", view: [] });
    expect(parseAppPath("/app/todos")).toEqual({ tab: "todos", view: [] });
    expect(parseAppPath("/app/todos/0190a1b2-0000-7000-8000-000000000002")).toEqual({
      tab: "todos",
      view: ["0190a1b2-0000-7000-8000-000000000002"],
    });
    expect(parseAppPath("/app/lists/0190a1b2-0000-7000-8000-000000000001")).toEqual({
      tab: "lists",
      view: ["0190a1b2-0000-7000-8000-000000000001"],
    });
    expect(parseAppPath("/app/more/settings/family")).toEqual({
      tab: "more",
      view: ["settings", "family"],
    });
  });

  // #1212: Rewards moved under Chores; a bookmark or a notification sent before still opens it.
  it("RWD-3: opens Rewards' old address as its page under Chores", () => {
    expect(parseAppPath("/app/rewards")).toEqual({ tab: "chores", view: ["rewards"] });
    expect(parseAppPath("/app/chores/rewards")).toEqual({ tab: "chores", view: ["rewards"] });
  });

  it("lands an unknown tab, or a path outside the app, on Home", () => {
    expect(parseAppPath("/app/inbox")).toEqual({ tab: "home", view: [] });
    expect(parseAppPath("/login")).toEqual({ tab: "home", view: [] });
  });
});

describe("isUnknownAppPath", () => {
  // #1407: a mistyped address rendered Home under it, with no hint that the page didn't exist.
  it("flags an app address whose section doesn't exist", () => {
    expect(isUnknownAppPath("/app/nonsense")).toBe(true);
    expect(isUnknownAppPath("/app/nonsense/deeper")).toBe(true);
    expect(isUnknownAppPath("/app/inbox")).toBe(true);
  });

  it("leaves Home, every section, and the views under them alone", () => {
    expect(isUnknownAppPath("/app")).toBe(false);
    expect(isUnknownAppPath("/app/")).toBe(false);
    expect(isUnknownAppPath("/app/home")).toBe(false);
    expect(isUnknownAppPath("/app/more/settings/family")).toBe(false);
    expect(isUnknownAppPath("/app/lists/anything")).toBe(false);
  });

  // RWD-3: Rewards' address from before #1212 still opens it under Chores.
  it("knows an old address the app still opens", () => {
    expect(isUnknownAppPath("/app/rewards")).toBe(false);
  });

  // The mobile app's bundle and the demo move a path outside /app to /app themselves.
  it("leaves a path outside the app alone", () => {
    expect(isUnknownAppPath("/")).toBe(false);
    expect(isUnknownAppPath("/login")).toBe(false);
    expect(isUnknownAppPath("/display/nonsense")).toBe(false);
  });
});

describe("appPath", () => {
  it("DASH-1: is the inverse of parseAppPath, with /app for Home", () => {
    expect(appPath("home")).toBe("/app");
    expect(appPath("calendar")).toBe("/app/calendar");
    expect(appPath("more")).toBe("/app/more");
    expect(appPath("more", "settings", "family")).toBe("/app/more/settings/family");
    for (const path of [
      "/app",
      "/app/calendar",
      "/app/more",
      "/app/more/settings",
      "/app/lists",
      "/app/lists/x",
      "/app/todos",
      "/app/todos/x",
    ]) {
      const route = parseAppPath(path);
      expect(appPath(route.tab, ...route.view)).toBe(path);
    }
  });
});
