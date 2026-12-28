// dashboard-drag.test.ts: a drag in Home's layout editor: it changes the layout only when a cell is crossed, and it
// ends on every way a pointer can go, so it's never left open.

import type { PlacedEntry } from "@app/shared";
import { describe, expect, it } from "vitest";
import { stepDrag, type Drag, type DragEvent } from "./dashboard-drag";
import type { GridMetrics } from "./dashboard-edit";

const layout: PlacedEntry[] = [
  { card: "agenda", visible: true, column: 1, row: 1, width: 4, height: 6 },
  { card: "meals", visible: true, column: 5, row: 1, width: 4, height: 3 },
];

// 12 columns of 100 px with no gap, and rows of 100 px, at 100%.
const grid: GridMetrics = { width: 1200, gap: 0, row: 100, zoom: 1 };

const down = (overrides: Partial<Extract<DragEvent, { type: "down" }>> = {}): DragEvent => ({
  type: "down",
  card: "meals",
  kind: "move",
  pointerId: 7,
  button: 0,
  x: 500,
  y: 50,
  layout,
  ...overrides,
});
const move = (
  x: number,
  y: number,
  more: { pointerId?: number; buttons?: number } = {},
): DragEvent => ({
  type: "move",
  pointerId: more.pointerId ?? 7,
  buttons: more.buttons ?? 1,
  x,
  y,
  grid,
});

/**
 * A drag begun on the meals card.
 *
 * @returns The drag.
 * @throws Error when no drag began, which fails the test.
 */
function begun(): Drag {
  const { drag } = stepDrag(null, down());
  if (drag === null) throw new Error("No drag");
  return drag;
}

describe("stepDrag", () => {
  it("DASH-2: starts on the main button, and ignores another button or a second pointer", () => {
    expect(stepDrag(null, down({ button: 2 })).drag).toBeNull();
    const drag = begun();
    expect(drag).toMatchObject({ card: "meals", pointerId: 7, crossed: { columns: 0, rows: 0 } });
    expect(stepDrag(drag, down({ card: "agenda", pointerId: 8 })).drag).toBe(drag);
  });

  // #1824: every pointermove re-rendered every card, even within the cell it was already in.
  it("DASH-2: gives a new layout only when the cells crossed change", () => {
    const drag = begun();
    expect(stepDrag(drag, move(530, 60)).layout).toBeUndefined();
    const crossed = stepDrag(drag, move(720, 60));
    expect(crossed.layout?.find((entry) => entry.card === "meals")).toMatchObject({ column: 7 });
    const again = stepDrag(crossed.drag, move(740, 70));
    expect(again.layout).toBeUndefined();
    expect(again.drag).toBe(crossed.drag);
  });

  it("DASH-2: resizes from the layout it began with", () => {
    const { drag } = stepDrag(null, down({ kind: "resize" }));
    const step = stepDrag(drag, move(600, 250));
    expect(step.layout?.find((entry) => entry.card === "meals")).toMatchObject({
      width: 5,
      height: 5,
    });
  });

  // #1824: a drag left open made every later pass over a handle or grip apply it again.
  it("DASH-2: ends on the release, a cancel, a lost capture, or the window losing the focus", () => {
    for (const type of ["up", "cancel", "lost"] as const) {
      expect(stepDrag(begun(), { type, pointerId: 7 })).toEqual({ drag: null, ended: "meals" });
    }
    expect(stepDrag(begun(), { type: "blur" })).toEqual({ drag: null, ended: "meals" });
  });

  it("DASH-2: ends at a move with no button held, its release missed, without moving anything", () => {
    expect(stepDrag(begun(), move(900, 400, { buttons: 0 }))).toEqual({
      drag: null,
      ended: "meals",
    });
  });

  it("DASH-2: leaves a drag alone for another pointer's moves and releases", () => {
    const drag = begun();
    expect(stepDrag(drag, move(900, 400, { pointerId: 8 }))).toEqual({ drag });
    expect(stepDrag(drag, { type: "up", pointerId: 8 })).toEqual({ drag });
  });

  it("changes nothing without a drag", () => {
    expect(stepDrag(null, move(900, 400))).toEqual({ drag: null });
    expect(stepDrag(null, { type: "up", pointerId: 7 })).toEqual({ drag: null });
    expect(stepDrag(null, { type: "blur" })).toEqual({ drag: null });
  });
});
