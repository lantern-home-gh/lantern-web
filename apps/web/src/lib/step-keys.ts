// step-keys.ts: stepping through a sequence with the left and right arrow keys, as a swipe steps through it on a touch
// screen, and the controls that keep those keys for themselves.

/**
 * What already uses the arrow keys while it has the focus, so a step viewer leaves them alone there: text fields and
 * selects move their caret or choice, and a toggle group (the Steps | Ingredients switch), a radio group, tabs, a
 * slider, a menu, or a listbox move between its items.
 */
export const ARROW_KEY_OWNERS = [
  "input",
  "textarea",
  "select",
  "[contenteditable='true']",
  "[data-slot='toggle-group']",
  "[role='radiogroup']",
  "[role='tablist']",
  "[role='slider']",
  "[role='menu']",
  "[role='listbox']",
].join(", ");

/**
 * The step an arrow key moves to: ArrowRight the next and ArrowLeft the one before, as a swipe moves on with content
 * going left.
 *
 * @param key - The key pressed (`KeyboardEvent.key`).
 * @param index - The step on screen, from 0.
 * @param total - How many steps there are.
 * @returns The step to show, or null for another key or a move past either end.
 */
export function arrowStep(key: string, index: number, total: number): number | null {
  const next = key === "ArrowRight" ? index + 1 : key === "ArrowLeft" ? index - 1 : null;
  return next !== null && next >= 0 && next < total ? next : null;
}
