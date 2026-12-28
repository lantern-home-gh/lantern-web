// grid-box.ts: where the Photos screen scrolls: with the app's own frame, like Home and every other screen, or in a box
// of its own on a display, whose tabs have no frame that scrolls.

import type { Surface } from "@/lib/navigation";

/** The Photos screen's classes: its column, and the box around its grid. */
export interface PhotosLayout {
  readonly screen: string;
  readonly grid: string;
}

/**
 * The Photos screen's layout, as Home's is laid out (`HomeScreen`).
 *
 * In the app, the screen's frame scrolls and keeps the bottom bar's room after the screen (`--app-bottom-bar`, the
 * shell's spacer), so the screen keeps its content's height, spilling past the frame as Home does, and the grid has no
 * scroll box of its own. In one, with the column held to the frame's height, the grid stopped short of the bar with the
 * spacer's band under it, instead of running under the bar to the page's foot (#1782). On a display the tab is held to
 * the screen's height, so the column is too, and the grid scrolls in its own box.
 *
 * @param surface - Where the screen is.
 * @returns The classes.
 */
export function photosLayout(surface: Surface): PhotosLayout {
  return surface === "display"
    ? { screen: "flex min-h-0 flex-1 flex-col gap-3", grid: "min-h-0 flex-1 overflow-y-auto" }
    : { screen: "flex flex-col gap-3", grid: "" };
}
