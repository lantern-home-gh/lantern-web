// cook-state.ts: cook mode's progress: the step on screen and the ingredients ticked off, changed by a pure reducer and
// kept per recipe in the tab's sessionStorage, so a reload comes back to the same step.

// The servings cooked for stay in the recipe page's address, which a reload keeps too.

import * as z from "zod";

/** Where cooking a recipe has got to. */
export interface CookState {
  /** The step on screen, from 0. */
  readonly step: number;
  /** The ingredients ticked off, by their place in the recipe. */
  readonly ticked: readonly number[];
}

/** Where cooking starts. */
export const COOK_START: CookState = { step: 0, ticked: [] };

/** A change to the progress. */
export type CookAction =
  | { readonly type: "next"; readonly steps: number }
  | { readonly type: "back" }
  | { readonly type: "go"; readonly step: number; readonly steps: number }
  | { readonly type: "tick"; readonly ingredient: number };

/**
 * The progress after a change. Steps stop at the first and the last; ticking an ingredient again unticks it.
 *
 * @param state - The progress before.
 * @param action - The change.
 * @returns The progress after.
 */
export function cookReducer(state: CookState, action: CookAction): CookState {
  switch (action.type) {
    case "next":
      return { ...state, step: Math.min(state.step + 1, Math.max(0, action.steps - 1)) };
    case "back":
      return { ...state, step: Math.max(0, state.step - 1) };
    case "go":
      return { ...state, step: Math.min(Math.max(0, action.step), Math.max(0, action.steps - 1)) };
    case "tick":
      return {
        ...state,
        ticked: state.ticked.includes(action.ingredient)
          ? state.ticked.filter((index) => index !== action.ingredient)
          : [...state.ticked, action.ingredient].sort((a, b) => a - b),
      };
  }
}

/**
 * The progress fitted to the recipe as it is now: it may have lost steps or ingredients since the progress was kept.
 *
 * @param state - The kept progress.
 * @param steps - How many steps the recipe has.
 * @param ingredients - How many ingredients it has.
 * @returns The progress, on its last step at most, with ticks only on ingredients it still has.
 */
export function fitCookState(state: CookState, steps: number, ingredients: number): CookState {
  return {
    ...state,
    step: Math.min(state.step, Math.max(0, steps - 1)),
    ticked: state.ticked.filter((index) => index < ingredients),
  };
}

/** The stored progress, checked when read back: storage is the browser's, and an older build may have written it. */
const storedSchema = z.object({
  step: z.int().nonnegative(),
  ticked: z.array(z.int().nonnegative()),
});

const keyOf = (recipeId: string) => `lantern.cook.${recipeId}`;

/**
 * The progress kept for a recipe, or the start when there is none or it doesn't read.
 *
 * @param recipeId - The recipe.
 * @param storage - The tab's storage; undefined where there is none.
 * @returns The progress.
 */
export function readCookState(recipeId: string, storage: Storage | undefined): CookState {
  try {
    const text = storage?.getItem(keyOf(recipeId)) ?? null;
    if (text === null) return COOK_START;
    const parsed = storedSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : COOK_START;
  } catch {
    // NOTE: storage can be off (a private window) or hold something that isn't JSON; cooking starts over.
    return COOK_START;
  }
}

/**
 * Keeps a recipe's progress for this tab.
 *
 * Side effects: writes sessionStorage; a browser that refuses storage just forgets on reload.
 *
 * @param recipeId - The recipe.
 * @param state - The progress.
 * @param storage - The tab's storage; undefined where there is none.
 */
export function writeCookState(recipeId: string, state: CookState, storage: Storage | undefined) {
  try {
    storage?.setItem(keyOf(recipeId), JSON.stringify(state));
  } catch {
    // Nothing to do: the progress lasts until the dialog closes.
  }
}
