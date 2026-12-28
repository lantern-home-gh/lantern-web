// dashboard.test.ts: arranging Home's cards: the default, an arrangement's order and visibility kept, a card it
// doesn't list following it, shown, places and the scale as written, and stored values read without failing.

import { describe, expect, it } from "vitest";
import {
  DASHBOARD_CARDS,
  arrangeCards,
  dashboardArrangementSchema,
  dashboardScaleSchema,
  storedArrangementSchema,
  storedScaleSchema,
} from "./dashboard";

describe("arrangeCards", () => {
  it("DASH-2: is every card in the default order without an arrangement, shown but This month", () => {
    expect(arrangeCards(undefined)).toEqual(
      DASHBOARD_CARDS.map((card) => ({ card, visible: card !== "budget" })),
    );
  });

  it("DASH-2: keeps an arrangement's order and hidden cards", () => {
    const cards = [
      { card: "countdowns", visible: true },
      { card: "agenda", visible: false },
      { card: "todos", visible: true },
      { card: "meals", visible: false },
      { card: "grocery", visible: true },
      { card: "chores", visible: false },
      { card: "photos", visible: true },
      { card: "budget", visible: true },
    ] as const;
    expect(arrangeCards(cards)).toEqual(cards);
  });

  // A module that ships later adds its card to the code: arrangements made before it list it nowhere. This month
  // starts hidden (BUD-6), so arrangements made before the budget don't grow it.
  it("DASH-3: puts a card the arrangement doesn't list after it, shown unless it starts hidden", () => {
    expect(
      arrangeCards([
        { card: "todos", visible: false },
        { card: "agenda", visible: true },
      ]),
    ).toEqual([
      { card: "todos", visible: false },
      { card: "agenda", visible: true },
      { card: "meals", visible: true },
      { card: "grocery", visible: true },
      { card: "countdowns", visible: true },
      { card: "chores", visible: true },
      { card: "photos", visible: true },
      { card: "budget", visible: false },
    ]);
  });

  it("keeps a card listed twice where it first stands", () => {
    expect(
      arrangeCards([
        { card: "meals", visible: false },
        { card: "meals", visible: true },
      ]).slice(0, 2),
    ).toEqual([
      { card: "meals", visible: false },
      { card: "agenda", visible: true },
    ]);
  });
});

describe("storedArrangementSchema", () => {
  // After a rollback, a stored arrangement can name a card this version doesn't have.
  it("leaves out entries it can't read, and reads a value that isn't a list as none", () => {
    expect(
      storedArrangementSchema.parse([
        { card: "photo", visible: true },
        { card: "meals", visible: false },
        "agenda",
      ]),
    ).toEqual([{ card: "meals", visible: false }]);
    expect(storedArrangementSchema.parse({ card: "meals" })).toBeUndefined();
    expect(storedArrangementSchema.parse(undefined)).toBeUndefined();
  });
});

describe("dashboardArrangementSchema", () => {
  it("refuses a card listed twice and a card it doesn't know", () => {
    expect(
      dashboardArrangementSchema.safeParse([
        { card: "meals", visible: true },
        { card: "meals", visible: false },
      ]).success,
    ).toBe(false);
    expect(dashboardArrangementSchema.safeParse([{ card: "photo", visible: true }]).success).toBe(
      false,
    );
    expect(dashboardArrangementSchema.safeParse([]).success).toBe(true);
  });
});

describe("a card's place on the grid", () => {
  const placed = { card: "meals", visible: true, column: 5, row: 2, width: 4, height: 3 } as const;

  it("DASH-2: takes a place and size within the grid, all four or none", () => {
    expect(dashboardArrangementSchema.safeParse([placed]).success).toBe(true);
    expect(
      dashboardArrangementSchema.safeParse([{ card: "meals", visible: true, column: 5 }]).success,
    ).toBe(false);
    for (const wrong of [{ column: 13 }, { width: 0 }, { row: 0 }, { height: 25 }, { row: 1.5 }]) {
      expect(
        dashboardArrangementSchema.safeParse([{ ...placed, ...wrong }]).success,
        JSON.stringify(wrong),
      ).toBe(false);
    }
  });

  // A stored place out of range is brought in by layoutCards; one that doesn't read at all leaves its card unplaced
  // rather than losing it.
  it("DASH-2: reads a stored place leniently, keeping the card when its place doesn't read", () => {
    expect(storedArrangementSchema.parse([{ ...placed, column: 14 }])).toEqual([
      { ...placed, column: 14 },
    ]);
    expect(storedArrangementSchema.parse([{ ...placed, row: "top" }])).toEqual([
      { card: "meals", visible: true },
    ]);
  });
});

describe("the scale", () => {
  it("DASH-2: takes 75 to 150 in steps of 5, and reads anything else stored as 100", () => {
    for (const scale of [75, 100, 150, 125]) expect(dashboardScaleSchema.parse(scale)).toBe(scale);
    for (const scale of [70, 155, 102, 100.5]) {
      expect(dashboardScaleSchema.safeParse(scale).success, String(scale)).toBe(false);
      expect(storedScaleSchema.parse(scale)).toBe(100);
    }
    expect(storedScaleSchema.parse(undefined)).toBe(100);
  });
});
