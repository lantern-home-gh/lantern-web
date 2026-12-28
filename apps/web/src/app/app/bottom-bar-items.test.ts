// bottom-bar-items.test.ts: the phone's bottom bar for each role and a device's choice of tabs, its current tab, and
// where the Rewards badge goes.

import { memberRoleSchema } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  BAR_CHOICES,
  barChoices,
  barCurrent,
  barHref,
  barTabs,
  badgeTab,
  chooseTab,
  mayOpenTab,
  readBarChoice,
  shownChoice,
  type BarTab,
} from "./bottom-bar-items";

/** The bar most people see. */
const DEFAULT_TABS: readonly BarTab[] = ["home", "calendar", "chores", "lists", "more"];

describe("barTabs", () => {
  // #1654: the round add button's place went to Chores; Home's own quick add button covers adding on a phone.
  it("gives adults, admins, and children Home, Calendar, Chores, Lists, and More", () => {
    for (const role of ["admin", "adult", "child", null] as const) {
      expect(barTabs(role, null, true)).toEqual(DEFAULT_TABS);
    }
  });

  // #1655: a device's own four, then More.
  it("shows the device's choice, with More last", () => {
    expect(barTabs("adult", ["budget", "todos", "meals", "home"], true)).toEqual([
      "budget",
      "todos",
      "meals",
      "home",
      "more",
    ]);
  });

  // APP-5: the contributor's app is Photos alone, whatever the device chose.
  it("APP-5: gives the contributor Photos and More", () => {
    expect(barTabs("contributor", ["meals", "todos", "home", "lists"], true)).toEqual([
      "photos",
      "more",
    ]);
  });

  // Whatever the bar holds, a tap must never lead somewhere the shell would send the person away from.
  it("APP-5: holds only tabs each role may open", () => {
    for (const role of memberRoleSchema.options) {
      for (const tab of barTabs(role, null, true)) expect(mayOpenTab(role, tab)).toBe(true);
    }
    expect(mayOpenTab("contributor", "home")).toBe(false);
  });
});

describe("barChoices", () => {
  // BUD-1: the budget is adults' and admins' alone, and only while an admin has it on.
  it("BUD-1: offers the budget to adults and admins while it's on", () => {
    expect(barChoices("adult", true)).toEqual(BAR_CHOICES);
    expect(barChoices("admin", false)).not.toContain("budget");
    expect(barChoices("child", true)).toEqual(BAR_CHOICES.filter((tab) => tab !== "budget"));
  });

  it("HOST-1: leaves Photos out where the household's plan has no photos", () => {
    expect(barChoices("adult", true, false)).toEqual(BAR_CHOICES.filter((tab) => tab !== "photos"));
  });

  it("APP-5: offers the contributor nothing", () => {
    expect(barChoices("contributor", true)).toEqual([]);
  });
});

describe("readBarChoice", () => {
  it("reads four different screens Lantern knows", () => {
    expect(readBarChoice(["meals", "home", "todos", "photos"])).toEqual([
      "meals",
      "home",
      "todos",
      "photos",
    ]);
  });

  // Anything else is the default: a value from another version, or damaged, never half a bar.
  it("reads anything else as the default", () => {
    expect(readBarChoice(null)).toBeNull();
    expect(readBarChoice("home")).toBeNull();
    expect(readBarChoice(["home", "calendar", "lists"])).toBeNull();
    expect(readBarChoice(["home", "home", "lists", "chores"])).toBeNull();
    expect(readBarChoice(["home", "calendar", "lists", "more"])).toBeNull();
    expect(readBarChoice(["home", "calendar", "lists", "recipes"])).toBeNull();
  });
});

describe("shownChoice", () => {
  // BUD-1: a budget switched off gives up its place without moving the others, and comes back once it's on again.
  it("fills a screen the person can't open in its place, from the first not already there", () => {
    const choice = ["home", "budget", "lists", "calendar"] as const;
    expect(shownChoice(choice, barChoices("adult", false))).toEqual([
      "home",
      "chores",
      "lists",
      "calendar",
    ]);
    expect(shownChoice(choice, barChoices("adult", true))).toEqual(choice);
  });

  it("shows the usual four without a choice", () => {
    expect(shownChoice(null, barChoices("child", false))).toEqual([
      "home",
      "calendar",
      "chores",
      "lists",
    ]);
  });
});

describe("chooseTab", () => {
  it("puts a screen in a place", () => {
    expect(chooseTab(["home", "calendar", "chores", "lists"], 2, "meals")).toEqual([
      "home",
      "calendar",
      "meals",
      "lists",
    ]);
  });

  // The four stay different: a screen already shown changes places with the one it replaces.
  it("swaps a screen already in another place", () => {
    expect(chooseTab(["home", "calendar", "chores", "lists"], 0, "lists")).toEqual([
      "lists",
      "calendar",
      "chores",
      "home",
    ]);
  });
});

describe("barHref", () => {
  it("leads to each tab's screen, Home being /app itself", () => {
    expect(barHref("home")).toBe("/app");
    expect(barHref("calendar")).toBe("/app/calendar");
    expect(barHref("more")).toBe("/app/more");
  });
});

describe("barCurrent", () => {
  it("marks the tab whose section is shown, under it too", () => {
    expect(barCurrent({ tab: "home", view: [] }, DEFAULT_TABS)).toBe("home");
    expect(barCurrent({ tab: "lists", view: ["abc"] }, DEFAULT_TABS)).toBe("lists");
    expect(barCurrent({ tab: "more", view: ["settings"] }, DEFAULT_TABS)).toBe("more");
  });

  it("marks More for a screen reached through its sheet", () => {
    expect(barCurrent({ tab: "meals", view: [] }, DEFAULT_TABS)).toBe("more");
    expect(barCurrent({ tab: "budget", view: ["year"] }, DEFAULT_TABS)).toBe("more");
  });

  it("marks Chores for its pages, Rewards among them", () => {
    expect(barCurrent({ tab: "chores", view: ["rewards"] }, DEFAULT_TABS)).toBe("chores");
  });

  it("marks nothing when no tab leads there", () => {
    expect(barCurrent({ tab: "meals", view: [] }, ["home", "calendar"])).toBeNull();
  });
});

describe("badgeTab", () => {
  it("RWD-4: puts the waiting requests on Chores when the bar holds it, else on More", () => {
    expect(badgeTab(DEFAULT_TABS)).toBe("chores");
    expect(badgeTab(["home", "calendar", "lists", "more"])).toBe("more");
  });
});
