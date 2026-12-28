// dashboard-edit.test.ts: the layout editor's rules: moving and resizing with the others making room, and the keyboard's
// steps.

// Also showing a card again, a pointer's travel in cells at any zoom, the words read out, and a phone's list saved
// without scrambling the wide layout.

import { layoutCards, overlaps, type DashboardEntry, type PlacedEntry } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  cellsCrossed,
  keepPlaces,
  moveTo,
  movedCards,
  phoneList,
  placeOf,
  placeWords,
  resizeTo,
  sameLayout,
  showOnGrid,
  stepCard,
} from "./dashboard-edit";

/** The default layout: three columns, agenda, todos, photos down the first. */
const DEFAULT = layoutCards(undefined);

/**
 * A card's place in a layout.
 *
 * @param layout - The layout.
 * @param card - The card.
 * @returns Its place.
 * @throws Error when the layout lacks the card.
 */
function at(layout: readonly PlacedEntry[], card: string) {
  const entry = layout.find((each) => each.card === card);
  if (entry === undefined) throw new Error(`no ${card}`);
  return placeOf(entry);
}

/**
 * Whether no two shown cards overlap.
 *
 * @param layout - The layout.
 * @returns Whether they're all apart.
 */
function apart(layout: readonly PlacedEntry[]): boolean {
  const shown = layout.filter((entry) => entry.visible);
  return shown.every((a, i) => shown.every((b, j) => i === j || !overlaps(a, b)));
}

/**
 * The shown cards in the order a phone stacks them: by row, then column (`inReadingOrder` on Home).
 *
 * @param layout - The layout.
 * @returns The cards, in that order.
 */
function stacked(layout: readonly PlacedEntry[]): string[] {
  return layout
    .filter((entry) => entry.visible)
    .toSorted((a, b) => a.row - b.row || a.column - b.column)
    .map((entry) => entry.card);
}

describe("moveTo", () => {
  // #1800: a card dropped on others pushes them down, in reading order, until each is clear.
  it("DASH-2: moves a card and makes the cards it lands on room below it", () => {
    const moved = moveTo(DEFAULT, "meals", 1, 1);
    expect(at(moved, "meals")).toEqual({ column: 1, row: 1, width: 4, height: 3 });
    // The agenda stood there: it goes down below the meals card, and the cards under it with it.
    expect(at(moved, "agenda")).toMatchObject({ column: 1, row: 4 });
    expect(at(moved, "todos")).toMatchObject({ column: 1, row: 10 });
    // The cards it didn't touch stay.
    expect(at(moved, "grocery")).toEqual(at(DEFAULT, "grocery"));
    expect(apart(moved)).toBe(true);
  });

  it("DASH-2: keeps a card within the grid however far it's dragged", () => {
    expect(at(moveTo(DEFAULT, "agenda", 20, -4), "agenda")).toMatchObject({ column: 9, row: 1 });
  });
});

describe("resizeTo", () => {
  it("DASH-2: resizes a card within its limits, making room beside and below it", () => {
    const wide = resizeTo(DEFAULT, "agenda", 12, 6);
    expect(at(wide, "agenda")).toEqual({ column: 1, row: 1, width: 12, height: 6 });
    expect(at(wide, "meals")).toMatchObject({ row: 7 });
    expect(apart(wide)).toBe(true);
    // Countdowns are at most six wide and at least two tall.
    expect(at(resizeTo(DEFAULT, "countdowns", 12, 1), "countdowns")).toMatchObject({
      width: 6,
      height: 2,
    });
  });

  it("DASH-2: moves a card in when it's made wider at the grid's edge", () => {
    expect(at(resizeTo(DEFAULT, "grocery", 6, 3), "grocery")).toMatchObject({
      column: 7,
      width: 6,
    });
  });
});

describe("stepCard", () => {
  // The keyboard's way: an arrow moves a cell, Shift with it resizes.
  it("DASH-2: moves a card a cell with an arrow, and resizes it with Shift", () => {
    expect(at(stepCard(DEFAULT, "meals", "ArrowRight", false), "meals")).toMatchObject({
      column: 6,
      row: 1,
    });
    expect(at(stepCard(DEFAULT, "meals", "ArrowDown", false), "meals")).toMatchObject({ row: 2 });
    expect(at(stepCard(DEFAULT, "meals", "ArrowRight", true), "meals")).toMatchObject({
      width: 5,
    });
    expect(at(stepCard(DEFAULT, "meals", "ArrowUp", true), "meals")).toMatchObject({ height: 2 });
  });

  it("DASH-2: changes nothing for a step past the grid's edge or the card's limits", () => {
    expect(sameLayout(stepCard(DEFAULT, "agenda", "ArrowLeft", false), DEFAULT)).toBe(true);
    expect(sameLayout(stepCard(DEFAULT, "agenda", "ArrowUp", false), DEFAULT)).toBe(true);
    const smallest = resizeTo(DEFAULT, "countdowns", 2, 2);
    expect(sameLayout(stepCard(smallest, "countdowns", "ArrowLeft", true), smallest)).toBe(true);
  });
});

describe("showOnGrid", () => {
  it("DASH-2: hides a card where it stands, and shows it again at the first free place", () => {
    const hidden = showOnGrid(DEFAULT, "agenda", false);
    expect(at(hidden, "agenda")).toEqual(at(DEFAULT, "agenda"));
    const full = resizeTo(showOnGrid(hidden, "meals", true), "meals", 4, 3);
    const shown = showOnGrid(full, "budget", true);
    expect(shown.find((entry) => entry.card === "budget")?.visible).toBe(true);
    expect(apart(shown)).toBe(true);
  });
});

describe("cellsCrossed", () => {
  const grid = { width: 1176, gap: 16, row: 80, zoom: 1 };

  // #1799 zooms Home: the pointer and the grid's width are in screen pixels, the gap and row in the grid's own.
  it("DASH-2: turns a pointer's travel into cells, to the nearest", () => {
    // A column's pitch is (1176 + 16) / 12 = 99.3; a row's is 96.
    expect(cellsCrossed(100, 96, grid)).toEqual({ columns: 1, rows: 1 });
    expect(cellsCrossed(-160, 40, grid)).toEqual({ columns: -2, rows: 0 });
    expect(cellsCrossed(-20, -20, grid)).toEqual({ columns: 0, rows: 0 });
  });

  it("DASH-2: counts Home's zoom, so a cell is as far as it looks at any scale", () => {
    // At 150%, a row is (80 + 16) * 1.5 = 144 screen pixels.
    expect(cellsCrossed(0, 144, { ...grid, zoom: 1.5 })).toEqual({ columns: 0, rows: 1 });
    expect(cellsCrossed(0, 144, grid)).toEqual({ columns: 0, rows: 2 });
  });
});

describe("placeWords", () => {
  it("DASH-2: says a card's place and size", () => {
    const words = (values: {
      name: string;
      column: number;
      row: number;
      width: number;
      height: number;
    }) =>
      `${values.name}, column ${String(values.column)}, row ${String(values.row)}, ${String(values.width)} wide, ${String(values.height)} tall`;
    expect(placeWords("Agenda", { column: 1, row: 1, width: 6, height: 4 }, words)).toBe(
      "Agenda, column 1, row 1, 6 wide, 4 tall",
    );
  });
});

describe("a phone's list", () => {
  it("DASH-2: lists the shown cards in reading order, then the hidden ones", () => {
    expect(phoneList(DEFAULT).map((entry) => entry.card)).toEqual([
      "agenda",
      "meals",
      "grocery",
      "countdowns",
      "chores",
      "todos",
      "photos",
      "budget",
    ]);
  });

  it("names the one card a move up a place moved", () => {
    expect([
      ...movedCards(["a", "b", "c", "d"] as never[], ["a", "c", "b", "d"] as never[]),
    ]).toHaveLength(1);
    expect(movedCards(["a", "b"] as never[], ["a", "b"] as never[]).size).toBe(0);
  });

  // #1800: a phone sets the order it stacks cards in; saving it mustn't scramble the desktop's layout.
  it("DASH-2: keeps the places of the cards a phone didn't change", () => {
    const list: DashboardEntry[] = phoneList(DEFAULT).map((entry) =>
      entry.card === "chores" ? { ...entry, visible: false } : entry,
    );
    const saved = keepPlaces(list, DEFAULT);
    for (const card of ["agenda", "meals", "grocery", "countdowns", "todos", "photos"]) {
      expect(at(saved, card)).toEqual(at(DEFAULT, card));
    }
    expect(saved.find((entry) => entry.card === "chores")?.visible).toBe(false);
  });

  it("DASH-2: puts a card a phone moved after the card before it, leaving the cards before it", () => {
    // Photos moved up to follow the agenda.
    const order = [
      "agenda",
      "photos",
      "meals",
      "grocery",
      "countdowns",
      "chores",
      "todos",
      "budget",
    ];
    const list = order.map((card) => ({ card, visible: card !== "budget" })) as DashboardEntry[];
    const saved = keepPlaces(list, DEFAULT);
    expect(at(saved, "agenda")).toEqual(at(DEFAULT, "agenda"));
    expect(stacked(saved)).toEqual(order.slice(0, -1));
    expect(apart(saved)).toBe(true);
  });

  // #2053: a card a phone moved up went to the first free place after the card before it, which was below every card
  // that kept its place, so Home stacked the cards as before and the move was lost.
  it("DASH-2: stacks every move and every show or hide in the list's order once read back", () => {
    const list = phoneList(DEFAULT);
    const lists: DashboardEntry[][] = list.flatMap((moving, from) => [
      ...list.flatMap((__, to) => {
        if (from === to) return [];
        const next = list.filter((___, index) => index !== from);
        next.splice(to, 0, moving);
        return [next];
      }),
      list.map((entry, index) => (index === from ? { ...entry, visible: !entry.visible } : entry)),
    ]);
    for (const next of lists) {
      const read = layoutCards(keepPlaces(next, DEFAULT));
      expect(stacked(read)).toEqual(
        next.filter((entry) => entry.visible).map((entry) => entry.card),
      );
      expect(apart(read)).toBe(true);
    }
  });

  it("DASH-2: moves only the cards the order needs to when one card goes down a place", () => {
    // Countdowns and chores swap: the cards before them stay where they were.
    const list = phoneList(DEFAULT);
    const from = list.findIndex((entry) => entry.card === "countdowns");
    const next = [...list];
    next.splice(from, 2, ...list.slice(from, from + 2).toReversed());
    const saved = keepPlaces(next, DEFAULT);
    for (const card of ["agenda", "meals", "grocery"]) {
      expect(at(saved, card)).toEqual(at(DEFAULT, card));
    }
    expect(stacked(saved)).toEqual(
      next.filter((entry) => entry.visible).map((entry) => entry.card),
    );
  });
});
