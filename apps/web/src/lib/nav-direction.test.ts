// nav-direction.test.ts: which way the phone app's screens move between paths, and how the browser's Back and Forward
// reverse or repeat a move.

import { describe, expect, it } from "vitest";
import {
  navDirection,
  pageOf,
  popDirection,
  reverseDirection,
  type NavMove,
} from "./nav-direction";

const LIST = "0190a1b2-0000-7000-8000-000000000001";
const OTHER = "0190a1b2-0000-7000-8000-000000000002";

describe("pageOf", () => {
  it("reads the segments under /app, without the query", () => {
    expect(pageOf("/app")).toEqual([]);
    expect(pageOf("/app/calendar?view=week")).toEqual(["calendar"]);
    expect(pageOf("/app/meals/recipes/abc")).toEqual(["meals", "recipes", "abc"]);
  });

  it("takes a dialog over Lists' or To-dos' board as the page behind it", () => {
    expect(pageOf("/app/lists/new")).toEqual(["lists"]);
    expect(pageOf(`/app/todos/${LIST}/edit`)).toEqual(["todos", LIST]);
    // A recipe's editor is a page of its own.
    expect(pageOf("/app/meals/recipes/abc/edit")).toEqual(["meals", "recipes", "abc", "edit"]);
  });

  it("knows nothing outside the app, the display least of all", () => {
    expect(pageOf("/display/calendar")).toBeNull();
    expect(pageOf("/login")).toBeNull();
  });
});

describe("navDirection", () => {
  it("pushes a page under the one shown, and pops back to it", () => {
    expect(navDirection("/app/lists", `/app/lists/${LIST}`)).toBe("push");
    expect(navDirection(`/app/lists/${LIST}`, "/app/lists")).toBe("pop");
    expect(navDirection("/app/meals", "/app/meals/recipes/abc")).toBe("push");
    expect(navDirection("/app/more", "/app/more/settings/family")).toBe("push");
  });

  it("pushes anything from Home, which is /app itself", () => {
    expect(navDirection("/app", "/app/chores")).toBe("push");
    expect(navDirection("/app/chores", "/app")).toBe("pop");
  });

  it("goes by depth between sections, and crossfades between pages as deep", () => {
    expect(navDirection("/app/calendar", "/app/chores/rewards")).toBe("push");
    expect(navDirection("/app/chores/rewards", "/app/calendar")).toBe("pop");
    expect(navDirection("/app/calendar", "/app/lists")).toBe("fade");
    expect(navDirection(`/app/lists/${LIST}`, `/app/lists/${OTHER}`)).toBe("fade");
  });

  // A filter or a week paged changes only the query, and a board's dialog opens over the page: neither may slide it.
  it("doesn't move for a change of query or a dialog over the board", () => {
    expect(navDirection("/app/calendar?view=week", "/app/calendar?view=month")).toBe("none");
    expect(navDirection("/app/lists", "/app/lists/new")).toBe("none");
    expect(navDirection(`/app/todos/${LIST}`, `/app/todos/${LIST}/edit`)).toBe("none");
  });

  it("never moves a display, or between the display and the app", () => {
    expect(navDirection("/display", "/display/calendar")).toBe("none");
    expect(navDirection("/app", "/display")).toBe("none");
  });
});

describe("reverseDirection", () => {
  it("swaps a push and a pop and keeps the rest", () => {
    expect(reverseDirection("push")).toBe("pop");
    expect(reverseDirection("pop")).toBe("push");
    expect(reverseDirection("fade")).toBe("fade");
    expect(reverseDirection("none")).toBe("none");
  });
});

describe("popDirection", () => {
  const tabSwitch: NavMove = { from: "/app", to: "/app/calendar", direction: "fade" };
  const opened: NavMove = { from: "/app/lists", to: `/app/lists/${LIST}`, direction: "push" };

  // Home to the calendar is a push by the paths, but from the bottom bar it crossfaded, so Back must too.
  it("reverses the move that made the entry when going back", () => {
    expect(popDirection([tabSwitch], "/app/calendar", "/app")).toBe("fade");
    expect(popDirection([opened], `/app/lists/${LIST}`, "/app/lists")).toBe("pop");
  });

  it("repeats it when going forward", () => {
    expect(popDirection([opened], "/app/lists", `/app/lists/${LIST}`)).toBe("push");
  });

  it("matches moves by page, so a query or a dialog doesn't hide them", () => {
    expect(popDirection([opened], `/app/lists/${LIST}?x=1`, "/app/lists/new")).toBe("pop");
  });

  it("takes the latest move between the two paths", () => {
    const later: NavMove = { from: "/app/calendar", to: "/app", direction: "pop" };
    expect(popDirection([tabSwitch, later], "/app", "/app/calendar")).toBe("push");
  });

  it("falls back on the paths without a move, as after a reload", () => {
    expect(popDirection([], `/app/lists/${LIST}`, "/app/lists")).toBe("pop");
    expect(popDirection([opened], "/app/chores", "/app")).toBe("pop");
  });
});
