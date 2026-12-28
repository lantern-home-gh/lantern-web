// plan-menu.ts: what the Meals week's Plan menu offers, which of its items ask for a PIN first, and which are
// unavailable: the app shows it to those who may plan, pages included; a display shows its writes to everyone.

import type { Surface } from "@/lib/navigation";

/** An item of the Plan menu. */
export type PlanMenuItem =
  "repeat" | "saveTemplate" | "applyTemplate" | "manageTemplates" | "slots";

/** An item, whether it goes through the screen's PIN prompt before it runs, and whether it can't run at all. */
export interface PlanMenuEntry {
  readonly item: PlanMenuItem;
  readonly guarded: boolean;
  readonly disabled: boolean;
}

/** The items that write to the week, in the menu's order. */
const WRITES: readonly PlanMenuItem[] = ["repeat", "saveTemplate", "applyTemplate"];

/** The items that open a page of the app's own: a display has no route to them, and a push there would sign it out. */
const PAGES: readonly PlanMenuItem[] = ["manageTemplates", "slots"];

/**
 * The Plan menu's items for a surface. In the app the menu is for adults and admins, with nothing guarded (the app
 * has no PIN prompt); a child or the contributor gets none. On a display the writes show without the pages, and each
 * asks for a PIN unless the display may already plan (an adult or admin elevated, or its own setting). Save week as
 * template is unavailable while the week has no meal to save, since a template of no meals adds nothing to a week.
 *
 * @param surface - The app or a display.
 * @param canEdit - Whether meals can change without a PIN (`activities.write`).
 * @param weekHasMeals - Whether the week on screen has a meal in a shown slot (false while it loads).
 * @returns The items to show, in order; empty for no menu.
 */
export function planMenuItems(
  surface: Surface,
  canEdit: boolean,
  weekHasMeals: boolean,
): PlanMenuEntry[] {
  const entry = (item: PlanMenuItem, guarded: boolean): PlanMenuEntry => ({
    item,
    guarded,
    disabled: item === "saveTemplate" && !weekHasMeals,
  });
  if (surface === "app") {
    return canEdit ? [...WRITES, ...PAGES].map((item) => entry(item, false)) : [];
  }
  return WRITES.map((item) => entry(item, !canEdit));
}
