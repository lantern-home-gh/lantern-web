// cards.test.ts: the screen each Home card opens on the app and on a display, the arrangement Home lays out, when
// Getting started leads Home, and the greeting's part of the day.

import { DASHBOARD_CARDS, arrangeCards, type Dashboard } from "@app/shared";
import { describe, expect, it } from "vitest";
import { cardPath, homeArrangement, partOfDay, shownCards, showsGettingStarted } from "./cards";

describe("cardPath", () => {
  it("DASH-1: opens each card's own screen in the app", () => {
    expect(DASHBOARD_CARDS.map((card) => cardPath("app", card))).toEqual([
      "/app/calendar",
      "/app/meals",
      "/app/lists",
      "/app/todos",
      "/app/countdowns",
      "/app/chores",
      "/app/photos",
      "/app/budget",
    ]);
  });

  // A display has no Countdowns tab: its card only shows them.
  it("DASH-1: stays on the display, where the countdowns card opens nothing", () => {
    expect(DASHBOARD_CARDS.map((card) => cardPath("display", card))).toEqual([
      "/display/calendar",
      "/display/meals",
      "/display/lists",
      "/display/todos",
      null,
      "/display/chores",
      "/display/photos",
      null,
    ]);
  });
});

describe("shownCards", () => {
  const entries = [
    { card: "todos", visible: true },
    { card: "agenda", visible: false },
    { card: "meals", visible: true },
    { card: "grocery", visible: true },
    { card: "countdowns", visible: true },
    { card: "photos", visible: true },
  ] as const;

  it("DASH-2: shows the shown cards in the arrangement's order", () => {
    const shown = ["todos", "meals", "grocery", "countdowns", "photos"];
    expect(shownCards(entries, "child")).toEqual(shown);
    expect(shownCards(entries, undefined)).toEqual(shown);
  });

  it("BUD-6: shows This month only where the budget is open to the person", () => {
    const budget = [{ card: "budget", visible: true }] as const;
    expect(shownCards(budget, "adult", true)).toEqual(["budget"]);
    expect(shownCards(budget, "adult")).toEqual([]);
    expect(shownCards(budget, undefined)).toEqual([]);
  });

  it("HOST-1: leaves the photos card out where the household's plan has no photos", () => {
    const photos = [{ card: "photos", visible: true }] as const;
    expect(shownCards(photos, "adult")).toEqual(["photos"]);
    expect(shownCards(photos, "adult", false, false)).toEqual([]);
  });

  // MEM-1: the contributor has no meals, lists, or to-dos, so no cards that open them; Photos is theirs (APP-5).
  it("leaves the contributor without the meals, grocery, and to-dos cards, but with the photos card", () => {
    expect(shownCards(entries, "contributor")).toEqual(["countdowns", "photos"]);
  });
});

describe("homeArrangement", () => {
  const own: Dashboard = {
    source: "member",
    scale: 100,
    cards: arrangeCards([
      { card: "photos", visible: true },
      { card: "agenda", visible: false },
    ]),
  };

  // One 5xx on a background refetch swapped the member's arrangement for the default, the hidden agenda shown again.
  it("DASH-2: keeps the arrangement read while a later refetch fails", () => {
    expect(homeArrangement(own, true, false)).toBe(own.cards);
    expect(homeArrangement(own, false, false)).toBe(own.cards);
  });

  // Offline, a restored cache's arrangement stays, hidden cards hidden.
  it("DASH-2: keeps the arrangement read while a refetch waits for the network", () => {
    expect(homeArrangement(own, false, true)).toBe(own.cards);
  });

  // A login without a member is refused its arrangement (403) and sees the default one.
  it("falls back to the default when the read failed with nothing to show", () => {
    expect(homeArrangement(undefined, true, false)).toEqual(arrangeCards(undefined));
  });

  // #1407: offline with an empty cache the read pauses, never failing, and Home showed only its greeting.
  it("DSP-8: falls back to the default while the first read waits for the network", () => {
    expect(homeArrangement(undefined, false, true)).toEqual(arrangeCards(undefined));
  });

  it("waits for the first read online", () => {
    expect(homeArrangement(undefined, false, false)).toBeUndefined();
  });
});

describe("showsGettingStarted", () => {
  it("SET-7: leads Home in the app for an admin, an adult, or a child at checklist", () => {
    for (const role of ["admin", "adult", "child"] as const) {
      expect(showsGettingStarted("app", "checklist", role, true)).toBe(true);
    }
  });

  // It's no card of DASHBOARD_CARDS: a display, which has no person's stage, never shows it.
  it("SET-7: never shows on a display", () => {
    expect(showsGettingStarted("display", "checklist", "admin", true)).toBe(false);
    expect(showsGettingStarted("display", "checklist", undefined, true)).toBe(false);
  });

  // The contributor's app is Photos alone (APP-5).
  it("SET-7: never shows to the contributor", () => {
    expect(showsGettingStarted("app", "checklist", "contributor", true)).toBe(false);
  });

  it("SET-7: shows only at checklist, never at welcome, done, or no stage", () => {
    for (const stage of ["welcome", "done", null] as const) {
      expect(showsGettingStarted("app", stage, "adult", true)).toBe(false);
    }
  });

  // A /me restored from the offline cache can say checklist after the card was hidden on another device.
  it("SET-7: waits for /me from the server during this page load", () => {
    expect(showsGettingStarted("app", "checklist", "adult", false)).toBe(false);
  });

  it("SET-7: never shows for a login without a member", () => {
    expect(showsGettingStarted("app", "checklist", undefined, true)).toBe(false);
    expect(showsGettingStarted("app", "checklist", null, true)).toBe(false);
  });
});

describe("partOfDay", () => {
  it("is morning until noon, afternoon until six, then evening", () => {
    expect([0, 11, 12, 17, 18, 23].map(partOfDay)).toEqual([
      "morning",
      "morning",
      "afternoon",
      "afternoon",
      "evening",
      "evening",
    ]);
  });
});
