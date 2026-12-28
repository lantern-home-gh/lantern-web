// dashboard-layout.test.ts: a layout made complete and valid: arrangements from before the grid read as the columns
// they showed, sizes clamped, cards past the last column moved in, overlaps moved down, missing cards placed.

import { describe, expect, it } from "vitest";
import { CARD_SIZES, DASHBOARD_CARDS, type DashboardEntry, type PlacedEntry } from "./dashboard";
import { clampPlace, firstFree, layoutCards, overlaps, readingOrder } from "./dashboard-layout";

/**
 * A layout's cards by name, with their places.
 *
 * @param entries - The layout.
 * @returns Each card to its place and whether it shows.
 */
function byCard(entries: readonly PlacedEntry[]) {
  return Object.fromEntries(entries.map(({ card, ...rest }) => [card, rest] as const)) as Record<
    string,
    Omit<PlacedEntry, "card">
  >;
}

/**
 * Whether no two shown cards of a layout overlap.
 *
 * @param entries - The layout.
 * @returns Whether they're all apart.
 */
function apart(entries: readonly PlacedEntry[]): boolean {
  const shown = entries.filter((entry) => entry.visible);
  return shown.every((a, i) => shown.every((b, j) => i === j || !overlaps(a, b)));
}

describe("layoutCards from an arrangement before the grid", () => {
  // #1798: nobody's Home may move on the upgrade, so the cards go into the same three columns Home dealt them
  // into, in the same order down each.
  it("DASH-2: deals the shown cards into three columns in turn, stacked at their starting heights", () => {
    const laid = byCard(layoutCards(undefined));
    // Column 1: agenda, todos, photos; column 2: meals, countdowns; column 3: grocery, chores.
    expect(laid.agenda).toEqual({ visible: true, column: 1, row: 1, width: 4, height: 6 });
    expect(laid.todos).toEqual({ visible: true, column: 1, row: 7, width: 4, height: 4 });
    expect(laid.photos).toEqual({ visible: true, column: 1, row: 11, width: 4, height: 4 });
    expect(laid.meals).toEqual({ visible: true, column: 5, row: 1, width: 4, height: 3 });
    expect(laid.countdowns).toEqual({ visible: true, column: 5, row: 4, width: 4, height: 2 });
    expect(laid.grocery).toEqual({ visible: true, column: 9, row: 1, width: 4, height: 3 });
    expect(laid.chores).toEqual({ visible: true, column: 9, row: 4, width: 4, height: 4 });
  });

  it("DASH-2: keeps the arrangement's order and its hidden cards, dealing only the shown ones", () => {
    const cards: DashboardEntry[] = [
      { card: "countdowns", visible: true },
      { card: "agenda", visible: false },
      { card: "todos", visible: true },
      { card: "meals", visible: true },
    ];
    const laid = layoutCards(cards);
    expect(laid.map((entry) => entry.card)).toEqual([
      "countdowns",
      "agenda",
      "todos",
      "meals",
      "grocery",
      "chores",
      "photos",
      "budget",
    ]);
    const at = byCard(laid);
    expect(at.countdowns).toMatchObject({ column: 1, row: 1 });
    expect(at.todos).toMatchObject({ column: 5, row: 1 });
    expect(at.meals).toMatchObject({ column: 9, row: 1 });
    // The cards added since follow, dealt on as before: grocery under countdowns, chores under todos.
    expect(at.grocery).toMatchObject({ column: 1, row: 3 });
    expect(at.chores).toMatchObject({ column: 5, row: 5 });
    expect(at.agenda?.visible).toBe(false);
    expect(at.budget?.visible).toBe(false);
    expect(apart(laid)).toBe(true);
  });
});

describe("layoutCards with places", () => {
  it("DASH-2: keeps a valid layout as it is", () => {
    const cards: DashboardEntry[] = DASHBOARD_CARDS.map((card, index) => ({
      card,
      visible: true,
      column: 1,
      row: index * 12 + 1,
      width: CARD_SIZES[card].initial.width,
      height: CARD_SIZES[card].initial.height,
    }));
    expect(layoutCards(cards)).toEqual(cards);
  });

  it("DASH-2: clamps a size to the card's limits and moves a card past the last column in", () => {
    const laid = byCard(
      layoutCards([
        { card: "countdowns", visible: true, column: 1, row: 1, width: 12, height: 1 },
        { card: "agenda", visible: true, column: 11, row: 5, width: 4, height: 6 },
      ]),
    );
    expect(laid.countdowns).toMatchObject({ column: 1, width: 6, height: 2 });
    // Four wide from column 11 would end past column 12: it ends there instead.
    expect(laid.agenda).toMatchObject({ column: 9, row: 5, width: 4 });
  });

  // The later card in the layout's order is the one that moves, down a row at a time until it's clear.
  it("DASH-2: moves the later of two overlapping cards down until it's clear", () => {
    const laid = byCard(
      layoutCards([
        { card: "agenda", visible: true, column: 1, row: 1, width: 6, height: 6 },
        { card: "meals", visible: true, column: 4, row: 3, width: 4, height: 3 },
      ]),
    );
    expect(laid.agenda).toMatchObject({ column: 1, row: 1 });
    expect(laid.meals).toMatchObject({ column: 4, row: 7 });
  });

  it("DASH-2: puts a shown card the layout doesn't place in the first free place, at its starting size", () => {
    const laid = layoutCards([
      { card: "agenda", visible: true, column: 1, row: 1, width: 12, height: 6 },
      { card: "meals", visible: true },
    ]);
    const at = byCard(laid);
    expect(at.meals).toEqual({ visible: true, column: 1, row: 7, width: 4, height: 3 });
    // The cards it doesn't list at all follow, shown but This month, which keeps a place without holding it.
    expect(at.grocery).toMatchObject({ visible: true, column: 5, row: 7 });
    expect(at.budget?.visible).toBe(false);
    expect(apart(laid)).toBe(true);
  });

  it("DASH-2: lets a hidden card keep its place without holding it from a shown one", () => {
    const at = byCard(
      layoutCards([
        { card: "agenda", visible: false, column: 1, row: 1, width: 4, height: 6 },
        { card: "meals", visible: true, column: 1, row: 1, width: 4, height: 3 },
      ]),
    );
    expect(at.agenda).toMatchObject({ visible: false, column: 1, row: 1 });
    expect(at.meals).toMatchObject({ column: 1, row: 1 });
  });
});

describe("the grid's rules", () => {
  it("clamps a place within the grid and the card", () => {
    expect(clampPlace("photos", { column: -3, row: 0, width: 1, height: 40 })).toEqual({
      column: 1,
      row: 1,
      width: 2,
      height: 8,
    });
  });

  it("finds the first free place row by row, left to right", () => {
    const taken = [{ column: 1, row: 1, width: 8, height: 2 }];
    expect(firstFree(taken, 4, 2)).toEqual({ column: 9, row: 1, width: 4, height: 2 });
    expect(firstFree(taken, 6, 2)).toEqual({ column: 1, row: 3, width: 6, height: 2 });
  });

  it("tells overlapping places from touching ones", () => {
    const a = { column: 1, row: 1, width: 4, height: 2 };
    expect(overlaps(a, { column: 4, row: 2, width: 2, height: 2 })).toBe(true);
    expect(overlaps(a, { column: 5, row: 1, width: 2, height: 2 })).toBe(false);
    expect(overlaps(a, { column: 1, row: 3, width: 4, height: 2 })).toBe(false);
  });

  it("DASH-2: reads the shown cards by row, then by column", () => {
    const order = readingOrder(layoutCards(undefined)).map((entry) => entry.card);
    expect(order).toEqual([
      "agenda",
      "meals",
      "grocery",
      "countdowns",
      "chores",
      "todos",
      "photos",
    ]);
  });
});
