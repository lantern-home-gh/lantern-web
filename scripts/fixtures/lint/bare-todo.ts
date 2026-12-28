// bare-todo.ts: TODO and FIXME markers with and without an issue reference.

// TODO: handle leap years
// FIXME this breaks at midnight
/*
 * TODO inside a block comment
 */
// TODO(#12): an issue reference makes this one acceptable.
// Mentioning a TODO marker mid-sentence is prose, and a todo list is a product term.

/**
 * Returns the input unchanged.
 *
 * @param value - Any number.
 * @returns The same number.
 */
export function identity(value: number): number {
  return value;
}
