// dashboard-arrange.test.ts: the dashboard arranger's edits: a card moved up or down a place, shown or hidden, a draft
// compared with what's saved, and the edits dropping a layout's places.

import { arrangeCards, layoutCards } from "@app/shared";
import { describe, expect, it } from "vitest";
import { moveCard, sameArrangement, showCard } from "./dashboard-arrange";

const DEFAULT = arrangeCards(undefined);

describe("moveCard", () => {
  it("DASH-2: moves a card a place up or down, the others keeping their order", () => {
    expect(moveCard(DEFAULT, 2, -1).map((entry) => entry.card)).toEqual([
      "agenda",
      "grocery",
      "meals",
      "todos",
      "countdowns",
      "chores",
      "photos",
      "budget",
    ]);
    expect(moveCard(DEFAULT, 0, 1).map((entry) => entry.card)).toEqual([
      "meals",
      "agenda",
      "grocery",
      "todos",
      "countdowns",
      "chores",
      "photos",
      "budget",
    ]);
  });

  it("leaves a card where it is at either end", () => {
    expect(moveCard(DEFAULT, 0, -1)).toEqual(DEFAULT);
    expect(moveCard(DEFAULT, DEFAULT.length - 1, 1)).toEqual(DEFAULT);
  });
});

describe("showCard and sameArrangement", () => {
  it("DASH-2: hides a card, which makes the draft differ until it's shown again", () => {
    const hidden = showCard(DEFAULT, "countdowns", false);
    expect(hidden.find((entry) => entry.card === "countdowns")?.visible).toBe(false);
    expect(sameArrangement(hidden, DEFAULT)).toBe(false);
    expect(sameArrangement(showCard(hidden, "countdowns", true), DEFAULT)).toBe(true);
    expect(sameArrangement(moveCard(DEFAULT, 1, 1), DEFAULT)).toBe(false);
  });
});

describe("the arranger on a layout", () => {
  // #1798: until the grid's editor (#1800), a move or a switch is dealt again from the order, as before the grid, so a
  // card moved up doesn't keep a place below the one it moved past.
  it("DASH-2: drops the cards' places on a move or a switch, so the order lays them out again", () => {
    const laid = layoutCards(undefined);
    expect(moveCard(laid, 1, -1)[0]).toEqual({ card: "meals", visible: true });
    expect(layoutCards(moveCard(laid, 1, -1))[0]).toMatchObject({
      card: "meals",
      column: 1,
      row: 1,
    });
    expect(showCard(laid, "budget", true).every((entry) => entry.column === undefined)).toBe(true);
  });
});
