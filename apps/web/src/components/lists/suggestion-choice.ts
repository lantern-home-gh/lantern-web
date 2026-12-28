// suggestion-choice.ts: the suggestion the app's quick-add field has chosen as the arrow keys move through the strip
// under it, and what Enter and Escape do then, decided on plain data; the strip and the field are the page's half.

/** What a key did to the choice. */
export interface ChoiceStep {
  /** The suggestion chosen now, by key, or null for none: the field's own line. */
  readonly active: string | null;
  /** The suggestion Enter picked, by key, or null. */
  readonly pick: string | null;
  /** Whether the key was the strip's, so the field's own action for it (Enter adding the line as typed) is cancelled. */
  readonly handled: boolean;
}

/**
 * A suggestion's key, unique among the strip's: a checked item put back and a product added are told apart, since
 * their ids come from different tables.
 *
 * @param suggestion - The suggestion's id and what it does.
 * @param suggestion.id - The item's or the product's id.
 * @param suggestion.kind - Whether it puts a checked item back or adds a product.
 * @returns The key.
 */
export function suggestionKey(suggestion: { readonly id: string; readonly kind: string }): string {
  return `${suggestion.kind}-${suggestion.id}`;
}

/**
 * A suggestion's element id, for the field's `aria-activedescendant`.
 *
 * @param listboxId - The strip's element id.
 * @param key - The suggestion's key ({@link suggestionKey}).
 * @returns The id.
 */
export function optionId(listboxId: string, key: string): string {
  return `${listboxId}-${key}`;
}

/**
 * What a key pressed in the field does to the suggestion chosen, as the ARIA combobox pattern has it (the focus stays
 * in the field, and the choice is shown and announced through `aria-activedescendant`):
 *
 * - **ArrowDown** chooses the next suggestion, the first from none, and wraps from the last to the first.
 * - **ArrowUp** chooses the one before, the last from none, and wraps from the first to the last.
 * - **Enter** picks the suggestion chosen and clears the choice; with none chosen it's left to the field, which adds
 *   the line as typed.
 * - **Escape** clears the choice; with none it's left alone.
 *
 * A choice that is no longer among the suggestions, because the line typed changed them, counts as none. With no
 * suggestions, no key is the strip's.
 *
 * @param keys - The suggestions shown, by key, in order.
 * @param active - The suggestion chosen, by key, or null.
 * @param key - The key pressed, as `KeyboardEvent.key` names it.
 * @returns The choice after the key, the suggestion it picked, and whether the key was the strip's.
 */
export function stepChoice(
  keys: readonly string[],
  active: string | null,
  key: string,
): ChoiceStep {
  const at = active === null ? -1 : keys.indexOf(active);
  const current = at < 0 ? null : active;
  const left: ChoiceStep = { active: current, pick: null, handled: false };
  if (keys.length === 0) return left;
  const last = keys.length - 1;
  switch (key) {
    case "ArrowDown":
      return {
        active: keys[at < 0 || at === last ? 0 : at + 1] ?? null,
        pick: null,
        handled: true,
      };
    case "ArrowUp":
      return { active: keys[at <= 0 ? last : at - 1] ?? null, pick: null, handled: true };
    case "Enter":
      return current === null ? left : { active: null, pick: current, handled: true };
    case "Escape":
      return current === null ? left : { active: null, pick: null, handled: true };
    default:
      return left;
  }
}
