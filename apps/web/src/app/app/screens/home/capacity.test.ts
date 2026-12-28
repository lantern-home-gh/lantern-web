// capacity.test.ts: how much each of Home's cards shows for its box: more when taller, fewer when shorter, the agenda's
// days counted in the lines that fit its measured room, the others' lines in their box's room, and the grocery rows.

import { CARD_SIZES } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  AGENDA_MAX_DAYS_AHEAD,
  agendaDaysAhead,
  bodyRoomRem,
  countdownsShown,
  cutTo,
  daysThatFit,
  fitGroups,
  groceryHeadings,
  groceryRowsEstimate,
  groceryShown,
  groceryView,
  todosLarge,
  todosShown,
} from "./capacity";

describe("daysThatFit", () => {
  // #1814: a grid row is about two lines of the week ahead, so counting days in rows left half of every card empty,
  // and a four-row card showed Today alone over an empty half.
  it("DASH-2: fills the room under Today with as many whole lines as fit under the heading", () => {
    // Four rows at 100%: about 180 px under Today, a 28 px heading, and 37 px lines.
    expect(daysThatFit(180, 28, 37)).toBe(4);
    expect(daysThatFit(28 + 37 * 6 + 36, 28, 37)).toBe(6);
  });

  it("DASH-2: shows none until the heading and one line fit, and two weeks at most", () => {
    expect(daysThatFit(60, 28, 37)).toBe(0);
    expect(daysThatFit(65, 28, 37)).toBe(1);
    expect(daysThatFit(5000, 28, 37)).toBe(AGENDA_MAX_DAYS_AHEAD);
    expect(daysThatFit(5000, 28, 37, 7)).toBe(7);
    // Nothing measured yet (a line of no height) shows none rather than every day.
    expect(daysThatFit(500, 0, 0)).toBe(0);
  });

  it("DASH-2: counts the same at any scale, since the room and the lines grow together", () => {
    expect(daysThatFit(180 * 1.5, 28 * 1.5, 37 * 1.5)).toBe(daysThatFit(180, 28, 37));
    expect(daysThatFit(180 * 0.75, 28 * 0.75, 37 * 0.75)).toBe(daysThatFit(180, 28, 37));
  });
});

describe("what a card shows for its rows", () => {
  // Stacked (a phone, a display in portrait), the agenda can't measure a box and keeps the rows' estimate.
  it("DASH-2: estimates the agenda's days stacked: three at its starting height, a week at most", () => {
    expect(agendaDaysAhead(CARD_SIZES.agenda.initial.height)).toBe(3);
    expect(agendaDaysAhead(CARD_SIZES.agenda.min.height)).toBe(0);
    expect(agendaDaysAhead(CARD_SIZES.agenda.max.height)).toBe(7);
  });

  it("DASH-2: lists two to-dos to a row, less the title's, and at least one", () => {
    expect(todosShown(CARD_SIZES.todos.min.height)).toBe(2);
    expect(todosShown(4)).toBe(6);
    expect(todosShown(10)).toBe(18);
    expect(todosShown(0)).toBe(1);
  });

  it("DASH-2: lists more countdowns as the card grows, up to ten", () => {
    expect(countdownsShown(CARD_SIZES.countdowns.initial.height)).toBe(3);
    expect(countdownsShown(3)).toBe(5);
    expect(countdownsShown(CARD_SIZES.countdowns.max.height)).toBe(10);
    expect(countdownsShown(0)).toBe(1);
  });

  // #1814: a line a row left most of a tall grocery card empty; its 1.5rem lines are counted in its box's room.
  it("DASH-2: fills the grocery card's box with its next items, about four names to a line", () => {
    expect(bodyRoomRem(3)).toBeCloseTo(11.125);
    expect(groceryShown(CARD_SIZES.grocery.initial.height)).toEqual({ items: 28, lines: 7 });
    expect(groceryShown(CARD_SIZES.grocery.min.height)).toEqual({ items: 12, lines: 3 });
    expect(groceryShown(1)).toEqual({ items: 4, lines: 1 });
  });
});

describe("the large grocery card", () => {
  // #1815: from four by four the grocery card lists its items as rows, under headings from six rows.
  it("DASH-2: shows a line of names while small, and rows from four columns and four rows", () => {
    expect(groceryView(CARD_SIZES.grocery.initial.width, CARD_SIZES.grocery.initial.height)).toBe(
      "names",
    );
    expect(groceryView(3, 8)).toBe("names");
    expect(groceryView(4, 4)).toBe("rows");
    expect(groceryView(CARD_SIZES.grocery.max.width, CARD_SIZES.grocery.max.height)).toBe("rows");
    expect(groceryHeadings(5)).toBe(false);
    expect(groceryHeadings(6)).toBe(true);
    expect(groceryRowsEstimate(4)).toBe(6);
  });

  const groups = [
    { key: "produce", items: ["apples", "pears", "kale"] },
    { key: "dairy", items: ["milk", "eggs"] },
    { key: "bakery", items: ["bread"] },
  ];

  it("DASH-2: fits whole groups and the rows that fit of the next, a heading over each", () => {
    // 40 px rows, 24 px headings, a 24 px "+N more" line.
    const sizes = { row: 40, heading: 24, more: 24 };
    expect(fitGroups(groups, { ...sizes, room: 3 * 24 + 6 * 40 }, true)).toEqual({
      groups,
      more: 0,
    });
    // Room for the produce group and one dairy row, with the "+N more" line kept back.
    const cut = fitGroups(groups, { ...sizes, room: 24 + 3 * 40 + 24 + 40 + 24 }, true);
    expect(cut.groups).toEqual([
      { key: "produce", items: ["apples", "pears", "kale"] },
      { key: "dairy", items: ["milk"] },
    ]);
    expect(cut.more).toBe(2);
  });

  it("DASH-2: keeps the '+N more' line's room back only when not every row fits", () => {
    const sizes = { row: 40, heading: 0, more: 30 };
    // Six rows exactly fill 240: no line needed.
    expect(fitGroups(groups, { ...sizes, room: 240 }, false).more).toBe(0);
    // 239 can't hold six, so the line's 30 comes off first: five rows' 200 still fit in 209.
    expect(fitGroups(groups, { ...sizes, room: 239 }, false).more).toBe(1);
    expect(fitGroups(groups, { ...sizes, room: 10 }, false)).toEqual({ groups: [], more: 6 });
  });

  it("DASH-2: counts rows alone for a stacked card's estimate", () => {
    const flat = [{ key: "items", items: groups.flatMap((group) => group.items) }];
    const fitted = fitGroups(flat, { room: 4, row: 1, heading: 0, more: 0 }, false);
    expect(fitted.groups[0]?.items).toEqual(["apples", "pears", "kale", "milk"]);
    expect(fitted.more).toBe(2);
  });
});

describe("the large to-dos card", () => {
  // #1816: from four columns by five rows the to-dos card lists every open to-do and adds one.
  it("DASH-2: is large from four columns and five rows, and small below either", () => {
    expect(todosLarge(CARD_SIZES.todos.initial.width, CARD_SIZES.todos.initial.height)).toBe(false);
    expect(todosLarge(4, 5)).toBe(true);
    expect(todosLarge(3, 10)).toBe(false);
    expect(todosLarge(8, 4)).toBe(false);
    expect(todosLarge(CARD_SIZES.todos.max.width, CARD_SIZES.todos.max.height)).toBe(true);
  });
});

describe("cutTo", () => {
  it("cuts a list to what fits and counts the rest, for a +N more", () => {
    expect(cutTo(["a", "b", "c", "d"], 3)).toEqual({ shown: ["a", "b", "c"], more: 1 });
    expect(cutTo(["a"], 3)).toEqual({ shown: ["a"], more: 0 });
  });
});
